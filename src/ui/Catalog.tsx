import { useEffect, useMemo, useState } from 'react';
import { loadCatalog, loadCatalogSong, type CatalogEntry } from '../music/catalog';
import type { Song } from '../music/types';
import { loadPref, savePref } from '../store/settings';

const LEVELS = ['', 'First steps', 'Beginner', 'Elementary', 'Intermediate', 'Advanced'];
type Sort = 'level' | 'title' | 'composer' | 'length';

const time = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Browse the public-domain catalog. Opening or adding a piece keeps it in "My songs". */
export function Catalog({ mine, onAdd, onOpen }: { mine: Song[]; onAdd: (song: Song) => Promise<void>; onOpen: (song: Song) => void }) {
  const [entries, setEntries] = useState<CatalogEntry[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [query, setQuery] = useState('');
  const [composer, setComposer] = useState('');
  const [level, setLevel] = useState<number>(() => loadPref('catalogLevel', 0));
  const [sort, setSort] = useState<Sort>(() => loadPref('catalogSort', 'level'));
  useEffect(() => savePref('catalogLevel', level), [level]);
  useEffect(() => savePref('catalogSort', sort), [sort]);

  const load = () => {
    setError('');
    loadCatalog().then(setEntries, () => setError('The catalog could not be loaded. Check your internet connection.'));
  };
  useEffect(load, []);

  const saved = useMemo(() => new Map(mine.map((s) => [s.id, s])), [mine]);
  const composers = useMemo(() => [...new Set((entries ?? []).map((e) => e.composer))].sort(), [entries]);
  const shown = useMemo(() => {
    const words = plain(query).split(/\s+/).filter(Boolean);
    const cmp: Record<Sort, (a: CatalogEntry, b: CatalogEntry) => number> = {
      level: (a, b) => a.level - b.level || a.composer.localeCompare(b.composer),
      title: (a, b) => a.title.localeCompare(b.title),
      composer: (a, b) => a.composer.localeCompare(b.composer) || a.level - b.level,
      length: (a, b) => a.seconds - b.seconds,
    };
    return (entries ?? [])
      .filter((e) => !level || e.level === level)
      .filter((e) => !composer || e.composer === composer)
      .filter((e) => words.every((w) => plain(`${e.title} ${e.composer} ${e.opus}`).includes(w)))
      .sort(cmp[sort]);
  }, [entries, query, level, composer, sort]);

  const get = async (e: CatalogEntry, open: boolean) => {
    if (busy) return;
    setBusy(e.id);
    setError('');
    try {
      let song = saved.get(e.id);
      if (!song) {
        song = await loadCatalogSong(e.id);
        await onAdd(song);
      }
      if (open) onOpen(song);
    } catch {
      setError(`“${e.title}” could not be opened. Check your internet connection and try again.`);
    } finally {
      setBusy('');
    }
  };

  return (
    <section className="catalog">
      <div className="section-head">
        <h2>Catalog</h2>
        <span className="muted small">
          {entries ? `${entries.length} complete public-domain pieces` : 'Loading…'}. Pieces you open are kept in My songs.
        </span>
      </div>
      <div className="lib-tools">
        <input className="search" type="search" placeholder="Search pieces or composers…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select value={level} onChange={(e) => setLevel(Number(e.target.value))} title="Level">
          <option value={0}>All levels</option>
          {[2, 3, 4, 5].map((l) => (
            <option key={l} value={l}>
              {LEVELS[l]}
            </option>
          ))}
        </select>
        <select value={composer} onChange={(e) => setComposer(e.target.value)} title="Composer">
          <option value="">All composers</option>
          {composers.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} title="Sort">
          <option value="level">Sort: easiest first</option>
          <option value="title">Sort: name</option>
          <option value="composer">Sort: composer</option>
          <option value="length">Sort: shortest first</option>
        </select>
      </div>
      {error && (
        <div className="error">
          {error}{' '}
          {!entries && (
            <button className="btn small" onClick={load}>
              Try again
            </button>
          )}
        </div>
      )}
      <ul className="catalog-list">
        {shown.map((e) => (
          <li key={e.id}>
            <button className="catalog-open" onClick={() => void get(e, true)} disabled={busy === e.id}>
              <span className={`level l${e.level}`}>{LEVELS[e.level]}</span>
              <span className="catalog-title">
                <b>{e.title}</b>
                <span className="muted small">
                  {e.composer}
                  {e.opus && ` · ${e.opus}`}
                </span>
              </span>
              <span className="muted small catalog-size">
                {e.bars} bars · {time(e.seconds)}
              </span>
            </button>
            {saved.has(e.id) ? (
              <span className="catalog-saved small" title="In My songs">
                ✓ Added
              </span>
            ) : (
              <button className="btn small" onClick={() => void get(e, false)} disabled={!!busy} title="Keep it in My songs without opening it">
                {busy === e.id ? '…' : '＋ Add'}
              </button>
            )}
            <a className="muted small" href={e.url} target="_blank" rel="noreferrer" title="Where this edition comes from">
              Source
            </a>
          </li>
        ))}
      </ul>
      {entries && !shown.length && <div className="empty muted">No pieces match.</div>}
      <p className="muted small">
        Editions from the Mutopia Project, all marked public domain by the people who typeset them. Levels are this app’s own estimate. Grace
        notes and trills are left out.
      </p>
    </section>
  );
}

/** Lower case without accents, so "etude" finds "Étude". */
const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
