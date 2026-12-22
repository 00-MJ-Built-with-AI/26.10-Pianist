import { changesBetween, fingerprints, merge, type Base, type Flat } from './merge';

/** The file kept in Drive. */
export interface SyncFile {
  app: 'pianist-sync';
  format: 1;
  rev: string;
  /** Versions this one was built on, newest first. */
  seen: string[];
  savedAt: number;
  data: Record<string, unknown>;
}

export interface RemoteStore {
  /** The current file and a tag that changes whenever it does; null when there is none yet. */
  get(): Promise<{ file: SyncFile; tag: string } | null>;
  tag(): Promise<string | null>;
  put(file: SyncFile): Promise<void>;
}

export interface SyncState {
  rev: string;
  base: Base;
}

export interface LocalStore {
  read(): Promise<Flat>;
  write(changes: Array<[string, unknown]>): Promise<void>;
  loadState(): Promise<SyncState | null>;
  saveState(s: SyncState): Promise<void>;
}

export interface SyncResult {
  /** Records changed on this device, and in Drive. */
  received: number;
  sent: number;
}

const KEEP_REVS = 60;
const newRev = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Nothing the player made is here, though there was something at the last sync: the browser's storage was cleared. */
function wiped(local: Flat, base: Base): boolean {
  const made = (k: string) => k.startsWith('song|') || k.startsWith('rec|');
  return ![...local.keys()].some(made) && Object.keys(base).some(made);
}

export async function syncOnce(remote: RemoteStore, local: LocalStore): Promise<SyncResult> {
  let received = 0;
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await remote.get();
    if (r && (r.file.app !== 'pianist-sync' || r.file.format !== 1)) {
      throw new Error('The copy in Google Drive was made by a newer version of Pianist. Reload this page to update.');
    }
    const here = await local.read();
    const state = await local.loadState();
    // Only trust the last sync if the file in Drive grew out of it; otherwise combine without deleting anything.
    const trusted = !!state && !!r && (r.file.rev === state.rev || r.file.seen.includes(state.rev)) && !wiped(here, state.base);
    const there: Flat = new Map(Object.entries(r?.file.data ?? {}));
    const merged = r ? merge(here, there, trusted ? state!.base : null) : here;
    const changes = changesBetween(here, merged);
    if (changes.length) await local.write(changes);
    received += changes.length;
    // From here on this device includes everything that was in Drive, even if the upload fails.
    if (r) await local.saveState({ rev: r.file.rev, base: fingerprints(there) });
    const outgoing = changesBetween(there, merged);
    if (r && !outgoing.length) return { received, sent: 0 };
    // Another device saved in the meantime: take its changes first.
    if ((await remote.tag()) !== (r?.tag ?? null)) continue;
    const file: SyncFile = {
      app: 'pianist-sync',
      format: 1,
      rev: newRev(),
      seen: r ? [r.file.rev, ...r.file.seen].slice(0, KEEP_REVS) : [],
      savedAt: Date.now(),
      data: Object.fromEntries(merged),
    };
    await remote.put(file);
    await local.saveState({ rev: file.rev, base: fingerprints(merged) });
    return { received, sent: outgoing.length };
  }
  throw new Error('Another device is syncing right now. Try again in a moment.');
}
