import { songToMusicXml } from '../music/musicxml';
import type { Song } from '../music/types';
import { deleteRecords, readAll, SHARED_DB, writeAll } from '../store/db';
import { deleteProfile, listProfiles, profileDbName, saveProfiles, settingsKey, type Profile } from '../store/profiles';
import type { LocalStore, SyncState } from './engine';
import type { Flat } from './merge';

const STORES = { sessions: 'id', bests: 'key', days: 'date', collections: 'id' } as const;
type StoreName = keyof typeof STORES;

/** Settings that belong to a device (its microphone, piano and screen), not to the player. */
const DEVICE_SETTINGS = new Set(['midiLatency', 'micLatency', 'micSensitivity', 'headphones', 'echoMidi', 'fullKeyboard', 'keyboardSize']);
/** Where the player last was: not worth syncing. */
const DEVICE_PREFS = new Set(['mode', 'shelf', 'todayOpen', 'reminded', 'catalogLevel', 'catalogSort', 'librarySort', 'txLast', 'exerciseDraft']);

export function isSynced(key: string): boolean {
  const [kind, , ...rest] = key.split('|');
  const name = rest.join('|');
  if (kind === 'set') return !DEVICE_SETTINGS.has(name);
  if (kind === 'pref') return !DEVICE_PREFS.has(name);
  return kind === 'song' || kind === 'profile' || kind === 'rec';
}

const prefKey = (profile: string, name: string) => `pianist.pref.${profile === 'default' ? '' : `${profile}.`}${name}`;

/** Splits off the first n parts; the rest may contain the separator. */
function parts(key: string, n: number): string[] {
  const all = key.split('|');
  return [...all.slice(0, n), all.slice(n).join('|')];
}

/** Sheet music that Pianist writes itself is left out and written again on the other device. */
function slim(song: Song): Song {
  if (song.source === 'musicxml') return song;
  const { scoreXml: _, ...rest } = song;
  return rest;
}

const STATE_DB = 'pianist-sync';

function stateDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(STATE_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('state');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withState<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await stateDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('state', mode);
      const req = run(tx.objectStore('state'));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const clearSyncState = () => withState('readwrite', (s) => s.clear());

export const localStore: LocalStore = {
  async read(): Promise<Flat> {
    const out: Flat = new Map();
    for (const s of await readAll<Song>(SHARED_DB, 'songs')) out.set(`song|${s.id}`, slim(s));
    for (const p of listProfiles()) {
      out.set(`profile|${p.id}`, p);
      for (const [store, keyPath] of Object.entries(STORES)) {
        for (const r of await readAll<Record<string, unknown>>(profileDbName(p.id), store)) out.set(`rec|${p.id}|${store}|${String(r[keyPath])}`, r);
      }
      const settings = JSON.parse(localStorage.getItem(settingsKey(p.id)) ?? '{}') as Record<string, unknown>;
      for (const [k, v] of Object.entries(settings)) out.set(`set|${p.id}|${k}`, v);
      const prefix = prefKey(p.id, '');
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith(prefix)) continue;
        const name = key.slice(prefix.length);
        if (p.id === 'default' && name.startsWith('p-')) continue; // another player's
        out.set(`pref|${p.id}|${name}`, localStorage.getItem(key)!);
      }
    }
    for (const key of [...out.keys()]) if (!isSynced(key)) out.delete(key);
    return out;
  },

  async write(changes): Promise<void> {
    changes = changes.filter(([k]) => isSynced(k));
    const removed = new Set(changes.filter(([k, v]) => k.startsWith('profile|') && v === undefined).map(([k]) => k.slice('profile|'.length)));
    removed.delete('default');

    // Players first, so their data has somewhere to go.
    const profiles = listProfiles();
    for (const [k, v] of changes) {
      if (!k.startsWith('profile|') || v === undefined) continue;
      const i = profiles.findIndex((p) => p.id === (v as Profile).id);
      if (i >= 0) profiles[i] = v as Profile;
      else profiles.push(v as Profile);
    }
    saveProfiles(profiles);

    const puts = new Map<string, unknown[]>();
    const dels = new Map<string, string[]>();
    const add = <T,>(m: Map<string, T[]>, at: string, v: T) => void (m.get(at)?.push(v) ?? m.set(at, [v]));
    const settings = new Map<string, Array<[string, unknown]>>();
    for (const [k, v] of changes) {
      const kind = k.slice(0, k.indexOf('|'));
      if (kind === 'song') {
        const at = `${SHARED_DB}|songs`;
        if (v === undefined) add(dels, at, k.slice('song|'.length));
        else {
          const song = v as Song;
          add(puts, at, song.scoreXml ? song : { ...song, scoreXml: songToMusicXml(song) });
        }
        continue;
      }
      const id = k.split('|')[1];
      if (kind === 'profile' || removed.has(id)) continue;
      if (kind === 'rec') {
        const [, , store, key] = parts(k, 3) as [string, string, StoreName, string];
        if (!(store in STORES)) continue;
        const at = `${profileDbName(id)}|${store}`;
        if (v === undefined) add(dels, at, key);
        else add(puts, at, v);
      } else if (kind === 'set') {
        add(settings, id, [parts(k, 2)[2], v]);
      } else if (kind === 'pref') {
        const name = prefKey(id, parts(k, 2)[2]);
        if (v === undefined) localStorage.removeItem(name);
        else localStorage.setItem(name, String(v));
      }
    }
    for (const [at, records] of puts) await writeAll(...(at.split('|') as [string, string]), records);
    for (const [at, keys] of dels) await deleteRecords(...(at.split('|') as [string, string]), keys);
    for (const [id, list] of settings) {
      const now = JSON.parse(localStorage.getItem(settingsKey(id)) ?? '{}') as Record<string, unknown>;
      for (const [k, v] of list) {
        if (v === undefined) delete now[k];
        else now[k] = v;
      }
      localStorage.setItem(settingsKey(id), JSON.stringify(now));
    }
    for (const id of removed) await deleteProfile(id);
  },

  loadState: async () => ((await withState('readonly', (s) => s.get('last'))) as SyncState | undefined) ?? null,
  saveState: async (state) => void (await withState('readwrite', (s) => s.put(state, 'last'))),
};
