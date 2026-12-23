import { activeProfileId } from './profiles';
import { getSettings } from './settings';

/**
 * Sound recordings of practice runs. They live in their own database, apart from the progress
 * records, so they are never part of the Google Drive sync or a backup file.
 */
export interface Take {
  id: string; // the report's id, or its own for free play
  profile: string;
  songId: string;
  title: string;
  date: number;
  durationSec: number;
  type: string;
  size: number;
  /** Never removed automatically. */
  keep: boolean;
  blob: Blob;
}

export const TAKES_EVENT = 'pianist-takes';
const DB = 'pianist-audio';

let opening: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('takes', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      opening = null;
      reject(req.error);
    };
  });
  return opening;
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('takes', mode);
    const req = fn(tx.objectStore('takes'));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

const changed = () => window.dispatchEvent(new Event(TAKES_EVENT));

/** Which recordings to remove so the rest fit: the oldest first, never those marked to keep, nor `except`. */
export function toRemove(takes: Array<Pick<Take, 'id' | 'date' | 'size' | 'keep'>>, limitBytes: number, except?: string): string[] {
  let total = takes.reduce((a, t) => a + t.size, 0);
  const out: string[] = [];
  for (const t of [...takes].sort((a, b) => a.date - b.date)) {
    if (total <= limitBytes) break;
    if (t.keep || t.id === except) continue;
    out.push(t.id);
    total -= t.size;
  }
  return out;
}

export async function listTakes(all = false): Promise<Take[]> {
  const takes = await run<Take[]>('readonly', (s) => s.getAll());
  return takes.filter((t) => all || t.profile === activeProfileId()).sort((a, b) => b.date - a.date);
}

export const getTake = (id: string): Promise<Take | undefined> => run<Take | undefined>('readonly', (s) => s.get(id));

export async function deleteTake(id: string): Promise<void> {
  await run('readwrite', (s) => s.delete(id));
  changed();
}

export async function setKeep(id: string, keep: boolean): Promise<void> {
  const t = await getTake(id);
  if (!t) return;
  await run('readwrite', (s) => s.put({ ...t, keep }));
  changed();
}

/** Saves a recording, making room for it by removing the oldest ones that aren't marked to keep. */
export async function saveTake(take: Omit<Take, 'profile' | 'size' | 'keep' | 'type'>): Promise<void> {
  const full: Take = { ...take, profile: activeProfileId(), size: take.blob.size, type: take.blob.type, keep: false };
  const limit = getSettings().audioLimitMB * 1e6;
  const room = async (max: number) => {
    const others = (await listTakes(true)).filter((t) => t.id !== full.id);
    for (const id of toRemove([...others, full], max, full.id)) await run('readwrite', (s) => s.delete(id));
  };
  await room(limit);
  try {
    await run('readwrite', (s) => s.put(full));
  } catch {
    // The browser is out of space: free half of what the recordings use and try once more.
    const used = (await listTakes(true)).reduce((a, t) => a + t.size, 0);
    await room(used / 2);
    await run('readwrite', (s) => s.put(full));
  }
  changed();
}

export const extensionOf = (type: string): string => (type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm');
