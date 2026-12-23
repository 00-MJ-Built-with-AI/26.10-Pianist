import { useEffect, useMemo, useState } from 'react';
import type { Report } from '../engine/types';
import { loadCatalog, loadCatalogSong, type CatalogEntry } from '../music/catalog';
import { LESSONS, PASS } from '../music/theory';
import type { Song } from '../music/types';
import type { Best } from '../store/db';
import { dayIndex } from '../store/plan';
import { playerLevel, suggestPieces, suggestTraining, type Suggestion } from '../store/recommend';
import { loadPref, savePref } from '../store/settings';
import type { ToolId } from './tools';

const LEVELS = ['', 'First steps', 'Beginner', 'Elementary', 'Intermediate', 'Advanced'];

/** What to learn next, from the player's level, results and favourite composers. */
export function NextUp({ songs, bests, sessions, onOpen, onTool }: { songs: Song[]; bests: Best[]; sessions: Report[]; onOpen: (song: Song, isNew: boolean) => void; onTool: (id: ToolId) => void }) {
  const [open, setOpen] = useState<boolean>(() => loadPref('nextOpen', true));
  const [catalog, setCatalog] = useState<CatalogEntry[]>([]);
  const [skip, setSkip] = useState<string[]>(() => loadPref('nextSkip', []));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (open)
      loadCatalog()
        .then(setCatalog)
        .catch(() => {}); // offline: the pieces already here are enough
  }, [open]);
  const pieces = useMemo(() => suggestPieces({ songs, catalog, bests, sessions, skip, day: dayIndex(new Date()) }), [songs, catalog, bests, sessions, skip]);
  const tip = useMemo(() => {
    const theory = loadPref<Record<string, { best: number }>>('theory', {});
    const lesson = LESSONS.find((l) => (theory[l.id]?.best ?? 0) < PASS);
    const tests = loadPref<Array<{ level: number }>>('sightTests', []);
    return suggestTraining({ sessions, reading: tests[0]?.level ?? null, level: playerLevel(new Map(songs.map((s) => [s.id, s.level])), bests).level, lessonsLeft: lesson?.title ?? null });
  }, [sessions, songs, bests]);
  const go = async (p: Suggestion) => {
    const have = songs.find((s) => s.id === p.id);
    if (have) return onOpen(have, false);
    setBusy(p.id);
    setError('');
    try {
      onOpen(await loadCatalogSong(p.id), true);
    } catch {
      setError('This piece couldn’t be downloaded. Check your internet connection.');
      setBusy('');
    }
  };
  return (
    <section className="next-up">
      <div className="today-head">
        <h2>What to learn next</h2>
        <span className="spacer" />
        <button
          className="icon-btn"
          aria-label={open ? 'Hide suggestions' : 'Show suggestions'}
          onClick={() => {
            savePref('nextOpen', !open);
            setOpen(!open);
          }}
        >
          {open ? '▾' : '▸'}
        </button>
      </div>
      {open && (
        <div className="next-grid">
          {pieces.map((p) => (
            <div key={p.id} className="next-card">
              <button className="next-main" disabled={busy === p.id} onClick={() => void go(p)}>
                <b>{p.title}</b>
                <span className="muted small">
                  {[p.composer, LEVELS[p.level]].filter(Boolean).join(' · ')}
                </span>
                <span className="small why">{busy === p.id ? 'Opening…' : p.why}</span>
              </button>
              <button
                className="icon-btn"
                aria-label={`Suggest something else than ${p.title}`}
                title="Not this one"
                onClick={() => {
                  const next = [...skip, p.id].slice(-60);
                  setSkip(next);
                  savePref('nextSkip', next);
                }}
              >
                ✕
              </button>
            </div>
          ))}
          {tip && (
            <div className="next-card train">
              <button className="next-main" onClick={() => onTool(tip.tool)}>
                <b>{tip.title}</b>
                <span className="muted small">Training</span>
                <span className="small why">{tip.why}</span>
              </button>
            </div>
          )}
        </div>
      )}
      {error && <div className="error small">{error}</div>}
    </section>
  );
}
