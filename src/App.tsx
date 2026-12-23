import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { resumeAudio, setBusVolume, setSound } from './audio/audio';
import { piano } from './audio/piano';
import { inputHub } from './input/hub';
import { installComputerKeyboard } from './input/keyboard';
import { connectMidi } from './input/midi';
import { importSongFile } from './music/importers';
import { builtinSongs } from './music/library';
import type { Song } from './music/types';
import { addSongs, newCollection, withoutSong, type Collection } from './store/collections';
import {
  dayKey,
  deleteCollection,
  deleteSong,
  listBests,
  listCollections,
  listDays,
  listSessions,
  listSongs,
  saveCollection,
  saveSong,
  type Best,
  type Day,
} from './store/db';
import type { Report } from './engine/types';
import { buildExercise, scaleExercise, sightReading, type SavedExercise } from './music/exercises';
import { buildPlan, type PlanItem } from './store/plan';
import { isShareFile, readShare } from './store/share';
import { recitalItems, type Recital } from './store/recital';
import { announce, checkAchievements, getChallenge, swapChallenge } from './store/achievements';
import { challengeProgress, type ChallengePick } from './store/challenge';
import type { ChallengeState } from './ui/Achievements';
import { useReminder } from './ui/reminder';
import { resolveTheme, useSettings, loadPref } from './store/settings';
import { InputBar } from './ui/InputBar';
import { InstallButton } from './ui/InstallButton';
import { ProfileMenu } from './ui/ProfileMenu';
import { SyncButton } from './ui/SyncPanel';
import { SYNCED_EVENT, syncSoon } from './sync/sync';
import { UpdateBadge } from './ui/UpdateBadge';
import { WhatsNew } from './ui/WhatsNew';
import { markNewsSeen, unseenNews, type NewsEntry } from './whatsNew';
import { Library, type Queue } from './ui/Library';
import type { PlayerPreset } from './ui/Player';
import type { EarKind } from './music/ear';
import { Progress } from './ui/Progress';
import { WeekNotice } from './ui/WeekReport';
import { SettingsPage } from './ui/SettingsPage';
import { TOOLS, type Tool, type ToolId } from './ui/tools';

// The practice screens carry the notation engine; load them when first opened.
const Player = lazy(() => import('./ui/Player').then((m) => ({ default: m.Player })));
const Recorder = lazy(() => import('./ui/Recorder').then((m) => ({ default: m.Recorder })));
const Transcriber = lazy(() => import('./ui/Transcriber').then((m) => ({ default: m.Transcriber })));
const Exercises = lazy(() => import('./ui/Exercises').then((m) => ({ default: m.Exercises })));
const Editor = lazy(() => import('./ui/Editor').then((m) => ({ default: m.Editor })));
const EarTraining = lazy(() => import('./ui/EarTraining').then((m) => ({ default: m.EarTraining })));
const PedalTraining = lazy(() => import('./ui/PedalTraining').then((m) => ({ default: m.PedalTraining })));
const Checkup = lazy(() => import('./ui/Checkup').then((m) => ({ default: m.Checkup })));
const Catalog = lazy(() => import('./ui/Catalog').then((m) => ({ default: m.Catalog })));
const Exam = lazy(() => import('./ui/Exam').then((m) => ({ default: m.Exam })));
const loading = <div className="loading muted">Loading…</div>;

type Tab = 'library' | 'catalog' | 'exercises' | 'progress' | 'settings';

type View =
  | { name: Tab | 'record' | 'checkup' | 'exam' | 'pedal'; weeksAgo?: number }
  | { name: 'transcribe'; file: File | null; collectionId: string | null }
  | { name: 'play'; song: Song; queue?: Queue; preset?: PlayerPreset; next?: () => Song; returnTo?: Tab; back?: View }
  | { name: 'edit'; song: Song; back: View }
  | { name: 'ear'; kind: EarKind | 'custom' }
  | { name: 'tool'; id: ToolId; file?: unknown; returnTo?: Tab };

export function App({ upToDate }: { upToDate?: Promise<void> }) {
  const [view, setView] = useState<View>({ name: 'library' });
  const [mine, setMine] = useState<Song[]>([]);
  const [bests, setBests] = useState<Best[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [sessions, setSessions] = useState<Report[]>([]);
  const [days, setDays] = useState<Day[]>([]);
  const [challenge, setChallenge] = useState<ChallengeState | null>(null);
  const [loaded, setLoaded] = useState(false);
  // After an update: what changed, once. Not over an app shortcut that opens something else.
  const [news, setNews] = useState<NewsEntry[] | 'all' | null>(() => {
    const fresh = unseenNews();
    return fresh.length && !new URLSearchParams(location.search).has('go') ? fresh : null;
  });
  const settings = useSettings();
  const builtin = useMemo(() => builtinSongs(), []);

  const load = useCallback(async () => {
    try {
      const [songs, b, cols, hist, d] = await Promise.all([listSongs(), listBests(), listCollections(), listSessions(Infinity), listDays()]);
      setMine(songs);
      setBests(b);
      setCollections(cols);
      setSessions(hist.slice(0, 300));
      setDays(d);
      const history = { sessions: hist, days: d, bests: b, songs: [...builtin, ...songs] };
      announce(checkAchievements(history));
      const c = getChallenge();
      setChallenge(c && { challenge: c, value: challengeProgress(c.pick, { ...history, now: new Date() }) });
    } catch (err) {
      console.warn('Storage unavailable', err);
    }
    setLoaded(true);
  }, [builtin]);

  /** After any change: read everything again, and sync it when that is switched on. */
  const refresh = useCallback(async () => {
    await load();
    syncSoon();
  }, [load]);

  useEffect(() => {
    void load();
    syncSoon(500);
    const onSynced = () => void load();
    // Coming back to the app: pick up what other devices did meanwhile.
    const onVisible = () => document.visibilityState === 'visible' && syncSoon(500);
    window.addEventListener(SYNCED_EVENT, onSynced);
    window.addEventListener('online', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener(SYNCED_EVENT, onSynced);
      window.removeEventListener('online', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load]);

  useEffect(() => installComputerKeyboard(), []);
  useReminder(days);
  const [reminderText, setReminderText] = useState<string | null>(null);
  // Sticky bars below the header need its height (it wraps onto two rows on narrow screens).
  const headRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = headRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--header-h', `${el.offsetHeight}px`));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const on = (e: Event) => setReminderText((e as CustomEvent<string>).detail);
    window.addEventListener('pianist-reminder', on);
    return () => window.removeEventListener('pianist-reminder', on);
  }, []);

  // Reconnect MIDI silently when the browser already allows it.
  useEffect(() => {
    navigator.permissions
      ?.query({ name: 'midi' as PermissionName })
      .then((p) => {
        if (p.state === 'granted') void connectMidi();
      })
      .catch(() => {});
  }, []);

  // Audio can only start after a user gesture; load the piano sound at the first one.
  useEffect(() => {
    const unlock = () => {
      void resumeAudio();
      void piano.load();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  useEffect(() => {
    inputHub.echoMidi = settings.echoMidi;
    inputHub.midiLatency = settings.midiLatency;
    setBusVolume('accomp', settings.accompVolume);
    setBusVolume('metronome', settings.metronomeVolume);
    setBusVolume('echo', settings.echoVolume);
    setBusVolume('guide', settings.guideVolume);
    setBusVolume('band', settings.bandVolume);
    setSound(settings.pianoSound, settings.reverb);
    inputHub.setControls(settings.handsFree ? settings.controls : {});
    piano.electric = settings.pianoSound === 'electric';
    // Theme and hand colours for the whole interface.
    const root = document.documentElement;
    const theme = resolveTheme(settings.theme);
    root.dataset.theme = theme;
    root.style.setProperty('--ts', String(settings.textSize));
    root.style.setProperty('--hand-r', settings.handColors.R);
    root.style.setProperty('--hand-l', settings.handColors.L);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f6f4ef' : '#0d0f14');
  }, [settings]);

  const onImport = async (files: File[], into: Collection | null) => {
    // A lesson, a performance or feedback someone sent opens on its own page.
    const sent = files.find((f) => isShareFile(f.name));
    if (sent) {
      try {
        setView({ name: 'tool', id: 'lessons', file: readShare(await sent.text()), returnTo: 'library' });
        return { imported: [], errors: [] };
      } catch (err) {
        return { imported: [], errors: [`${sent.name}: ${err instanceof Error ? err.message : String(err)}`] };
      }
    }
    const imported: Song[] = [];
    const errors: string[] = [];
    for (const file of files) {
      try {
        const song = await importSongFile(file);
        await saveSong(song);
        imported.push(song);
      } catch (err) {
        errors.push(`${file.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (into && imported.length) await saveCollection(addSongs(into, imported.map((s) => s.id)));
    await refresh();
    // A single file opens straight away; a batch stays in the library to be organised.
    if (files.length === 1 && imported.length === 1 && !into) setView({ name: 'play', song: imported[0] });
    return { imported, errors };
  };

  const plan = useMemo(
    () => [
      ...recitalItems(loadPref<Recital[]>('recitals', []), [...builtin, ...mine], sessions, new Date()),
      ...buildPlan({
        today: new Date(),
        sessions,
        songs: [...builtin, ...mine],
        bests,
        options: { items: settings.planItems, maxFix: settings.maxFix, warmups: loadPref<SavedExercise[]>('myExercises', []) },
      }),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sessions, builtin, mine, bests, settings.planItems, settings.maxFix, view.name],
  );
  const todaySeconds = days.find((d) => d.date === dayKey())?.seconds ?? 0;
  const lastPlayed = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of sessions) if ((m.get(r.songId) ?? 0) < r.date) m.set(r.songId, r.date);
    return m;
  }, [sessions]);

  const openPlanItem = (item: PlanItem) => {
    const l = item.launch;
    if (l.type === 'song') {
      const song = [...builtin, ...mine].find((s) => s.id === l.songId);
      if (song) setView({ name: 'play', song, preset: item.preset });
    } else if (l.type === 'custom') {
      const x = loadPref<SavedExercise[]>('myExercises', []).find((e) => e.id === l.id);
      if (x) setView({ name: 'play', song: buildExercise(x.spec, x.id), preset: item.preset });
    } else if (l.type === 'scale') {
      setView({ name: 'play', song: scaleExercise({ ...l, beats: 1, bpm: 80 }), preset: item.preset });
    } else {
      setView({
        name: 'play',
        song: sightReading(l.level, l.bars, l.seed),
        preset: item.preset,
        next: () => sightReading(l.level, l.bars, Math.floor(Math.random() * 1e9)),
      });
    }
  };

  // App shortcuts (the menu of the app's icon) open the app with ?go=…
  const goRef = useRef<() => void>(() => {});
  goRef.current = () => {
    const go = new URLSearchParams(location.search).get('go');
    if (!go) return;
    if (go === 'continue') {
      const songs = [...builtin, ...mine];
      const last = sessions.find((r) => songs.some((s) => s.id === r.songId));
      if (last) setView({ name: 'play', song: songs.find((s) => s.id === last.songId)! });
    } else if (go === 'plan') {
      const next = plan.find((i) => !i.done);
      if (next) openPlanItem(next);
    } else if (go === 'checkup') setView({ name: 'checkup' });
    // Once the app is known to stay (no update about to reload it), a refresh shouldn't jump again.
    void upToDate?.then(() => history.replaceState(null, '', location.pathname));
  };
  useEffect(() => {
    if (loaded) goRef.current();
  }, [loaded]);

  const openChallenge = (p: ChallengePick) => {
    const song = p.kind === 'raise' && [...builtin, ...mine].find((s) => s.id === p.songId);
    setView(song ? { name: 'play', song, preset: { mode: 'practice', loop: null } } : { name: p.kind === 'raise' ? 'library' : 'exercises' });
  };
  const onSwapChallenge = () => {
    swapChallenge({ sessions, days, bests, songs: [...builtin, ...mine] });
    void refresh();
  };
  const challengeProps = settings.weeklyChallenge && challenge ? { state: challenge, onAct: openChallenge, onSwap: onSwapChallenge } : null;

  const onCreateCollection = async (name: string, songIds: string[] = []) => {
    const c = addSongs(newCollection(name), songIds);
    await saveCollection(c);
    await refresh();
    return c;
  };

  if (view.name === 'play') {
    const { queue, next } = view;
    return (
      <Suspense fallback={loading}>
        <Player
          key={view.song.id}
          song={view.song}
          queue={queue}
          preset={view.preset}
          nextAction={next ? { label: '↻ New piece', run: () => setView({ ...view, song: next() }) } : undefined}
          onNavigate={(song) => setView({ name: 'play', song, queue })}
          onEdit={() => setView({ name: 'edit', song: view.song, back: view })}
          onMake={async (song) => {
            await saveSong(song);
            await refresh();
            setView({ name: 'play', song });
          }}
          onExit={() => setView(view.back ?? { name: view.returnTo ?? 'library' })}
          onSaved={refresh}
        />
      </Suspense>
    );
  }

  if (view.name === 'edit') {
    return (
      <Suspense fallback={loading}>
        <Editor
          song={view.song}
          onCancel={() => setView(view.back)}
          onSave={async (song) => {
            await saveSong(song);
            await refresh();
            setView({ name: 'play', song });
          }}
        />
      </Suspense>
    );
  }

  return (
    <div className="shell">
      <a className="skip-link" href="#content" onClick={(e) => { e.preventDefault(); document.getElementById('content')?.focus(); }}>
        Skip to the page
      </a>
      <header className="app-head" ref={headRef}>
        <button className="brand" onClick={() => setView({ name: 'library' })} title="Library">
          <img src="/favicon.svg" alt="" width={28} height={28} />
          Pianist
        </button>
        <nav className="nav" aria-label="Pages">
          {(['library', 'catalog', 'exercises', 'progress', 'settings'] as const).map((n) => (
            <button key={n} className={`tab ${view.name === n ? 'active' : ''}`} aria-current={view.name === n ? 'page' : undefined} onClick={() => setView({ name: n })}>
              {n[0].toUpperCase() + n.slice(1)}
            </button>
          ))}
        </nav>
        <span className="spacer" />
        <ProfileMenu />
        <InstallButton />
        <InputBar />
        <SyncButton />
        <UpdateBadge onNews={() => setNews('all')} />
      </header>
      {reminderText && (
        <div className="reminder-banner">
          ⏰ {reminderText}
          <button className="icon-btn" onClick={() => setReminderText(null)} aria-label="Dismiss">
            ✕
          </button>
        </div>
      )}
      {view.name === 'library' && <WeekNotice days={days} onOpen={() => setView({ name: 'progress', weeksAgo: 1 })} />}
      {news && (
        <WhatsNew
          entries={news === 'all' ? undefined : news}
          onClose={() => {
            markNewsSeen();
            setNews(null);
          }}
          onTool={(id) => {
            markNewsSeen();
            setNews(null);
            setView({ name: 'tool', id, returnTo: 'library' });
          }}
        />
      )}
      <main className="main" id="content" tabIndex={-1}>
        {view.name === 'library' && (
          <Library
            builtin={builtin}
            mine={mine}
            bests={bests}
            collections={collections}
            plan={plan}
            todaySeconds={todaySeconds}
            lastPlayed={lastPlayed}
            onOpenPlan={openPlanItem}
            challenge={challengeProps}
            suggestions={
              settings.suggestNext
                ? {
                    songs: [...builtin, ...mine],
                    bests,
                    sessions,
                    onOpen: async (song, isNew) => {
                      if (isNew) {
                        await saveSong(song);
                        await refresh();
                      }
                      setView({ name: 'play', song });
                    },
                    onTool: (id) => setView({ name: 'tool', id, returnTo: 'library' }),
                  }
                : null
            }
            onOpen={(song, queue) => setView({ name: 'play', song, queue })}
            onImport={onImport}
            onRecord={() => setView({ name: 'record' })}
            onCatalog={() => setView({ name: 'catalog' })}
            onTranscribe={(file, collection) => setView({ name: 'transcribe', file, collectionId: collection?.id ?? null })}
            onDelete={async (song) => {
              if (!window.confirm(`Delete "${song.title}" from your songs?`)) return;
              await deleteSong(song.id);
              await Promise.all(withoutSong(collections, song.id).map(saveCollection));
              await refresh();
            }}
            onCreateCollection={onCreateCollection}
            onSaveCollection={async (c) => {
              setCollections((cols) => cols.map((x) => (x.id === c.id ? c : x)));
              await saveCollection(c);
              await refresh();
            }}
            onDeleteCollection={async (c) => {
              await deleteCollection(c.id);
              await refresh();
            }}
          />
        )}
        {view.name === 'catalog' && (
          <Suspense fallback={loading}>
            <Catalog
              mine={mine}
              onAdd={async (song) => {
                await saveSong(song);
                await refresh();
              }}
              onOpen={(song) => setView({ name: 'play', song, returnTo: 'catalog' })}
            />
          </Suspense>
        )}
        {view.name === 'exercises' && (
          <Suspense fallback={loading}>
            <Exercises
              onStart={(l) => setView({ name: 'play', song: l.song, preset: l.preset, next: l.next, returnTo: 'exercises' })}
              onEar={(kind) => setView({ name: 'ear', kind })}
              onExam={() => setView({ name: 'exam' })}
              onPedal={() => setView({ name: 'pedal' })}
              onTool={(id) => setView({ name: 'tool', id })}
            />
          </Suspense>
        )}
        {view.name === 'ear' && (
          <Suspense fallback={loading}>
            <EarTraining initialKind={view.kind} onExit={() => setView({ name: 'exercises' })} />
          </Suspense>
        )}
        {view.name === 'tool' &&
          (() => {
            const { Component } = TOOLS[view.id] as Tool;
            return (
              <Suspense fallback={loading}>
                <Component
                  key={view.id}
                  songs={[...mine, ...builtin]}
                  file={view.file}
                  onExit={() => {
                    setView({ name: view.returnTo ?? 'exercises' });
                    void refresh();
                  }}
                  onPlay={(song, preset) => setView({ name: 'play', song, preset, back: { ...view, file: undefined } })}
                  onSave={async (song) => {
                    await saveSong(song);
                    await refresh();
                  }}
                  onOpenTool={(id) => setView({ name: 'tool', id, returnTo: view.returnTo })}
                />
              </Suspense>
            );
          })()}
        {view.name === 'pedal' && (
          <Suspense fallback={loading}>
            <PedalTraining onExit={() => setView({ name: 'exercises' })} />
          </Suspense>
        )}
        {view.name === 'progress' && <Progress songs={[...builtin, ...mine]} weeksAgo={view.weeksAgo} challenge={challengeProps} onOpenSong={(song, preset) => setView({ name: 'play', song, preset, returnTo: 'progress' })} />}
        {view.name === 'settings' && <SettingsPage onCheckup={() => setView({ name: 'checkup' })} />}
        {view.name === 'exam' && (
          <Suspense fallback={loading}>
            <Exam
              songs={[...mine, ...builtin]}
              onExit={() => {
                setView({ name: 'exercises' });
                void refresh();
              }}
            />
          </Suspense>
        )}
        {view.name === 'checkup' && (
          <Suspense fallback={loading}>
            <Checkup onClose={() => setView({ name: 'settings' })} />
          </Suspense>
        )}
        {view.name === 'transcribe' && (
          <Suspense fallback={loading}>
            <Transcriber
              initialFile={view.file}
              defaultCollectionId={view.collectionId}
              collections={collections}
              onCancel={() => setView({ name: 'library' })}
              onSaved={async (song, collection) => {
                await saveSong(song);
                if (collection) await saveCollection(addSongs(collection, [song.id]));
                await refresh();
                setView({ name: 'play', song });
              }}
              onSavedMany={async (songs, collection, newName) => {
                for (const s of songs) await saveSong(s);
                const ids = songs.map((s) => s.id);
                if (newName) await saveCollection(addSongs(newCollection(newName), ids));
                else if (collection) await saveCollection(addSongs(collection, ids));
                await refresh();
                setView({ name: 'library' });
              }}
            />
          </Suspense>
        )}
        {view.name === 'record' && (
          <Suspense fallback={loading}>
            <Recorder
              onCancel={() => setView({ name: 'library' })}
              onSaved={async (song) => {
                await saveSong(song);
                await refresh();
                setView({ name: 'play', song });
              }}
            />
          </Suspense>
        )}
      </main>
    </div>
  );
}
