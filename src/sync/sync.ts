import { useSyncExternalStore } from 'react';
import { reloadSettings } from '../store/settings';
import { DriveError, DriveStore } from './drive';
import { syncOnce, type SyncResult } from './engine';
import { currentToken, forgetToken, revoke, signIn } from './google';
import { clearSyncState, localStore } from './local';

/** Keeps this device in step with the copy in the player's Google Drive. */

export interface SyncStatus {
  /** Syncing is switched on for this browser. */
  on: boolean;
  busy: boolean;
  /** Google wants a new sign-in (one click). */
  needsSignIn: boolean;
  lastAt: number | null;
  error: string | null;
  lastResult: SyncResult | null;
}

const KEY = 'pianist.sync';
/** Fired after a sync changed something on this device. */
export const SYNCED_EVENT = 'pianist-synced';

function saved(): { on: boolean; lastAt: number | null } {
  try {
    return { on: false, lastAt: null, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as object) };
  } catch {
    return { on: false, lastAt: null };
  }
}

const first = saved();
let status: SyncStatus = { ...first, busy: false, needsSignIn: first.on && !currentToken(), error: null, lastResult: null };
const listeners = new Set<() => void>();

function set(patch: Partial<SyncStatus>) {
  status = { ...status, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify({ on: status.on, lastAt: status.lastAt }));
  } catch {
    // lasts for this visit
  }
  listeners.forEach((l) => l());
}

export function useSync(): SyncStatus {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => status,
    () => status,
  );
}

let again = false;

async function run(token: string): Promise<void> {
  if (status.busy) {
    again = true;
    return;
  }
  set({ busy: true, error: null });
  try {
    const lastResult = await syncOnce(new DriveStore(token), localStore);
    set({ on: true, busy: false, needsSignIn: false, lastAt: Date.now(), lastResult });
    if (lastResult.received) {
      reloadSettings();
      window.dispatchEvent(new Event(SYNCED_EVENT));
    }
  } catch (err) {
    if (err instanceof DriveError && err.status === 401) {
      forgetToken();
      set({ busy: false, needsSignIn: true });
    } else {
      set({ busy: false, error: err instanceof TypeError ? 'No connection to Google Drive. Pianist will try again later.' : err instanceof Error ? err.message : String(err) });
    }
  }
  if (again) {
    again = false;
    syncSoon();
  }
}

/** Sync now; opens Google's window when a sign-in is needed, so call it from a click. */
export async function syncNow(): Promise<void> {
  if (status.busy) return;
  set({ error: null });
  let token = currentToken();
  if (!token) {
    try {
      token = await signIn();
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return;
    }
  }
  await run(token);
}

let timer = 0;

/** After a change (a finished run, a new song): sync shortly, if signed in. Never opens a window. */
export function syncSoon(delay = 4000): void {
  if (!status.on) return;
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    const token = currentToken();
    if (token) void run(token);
    else if (!status.needsSignIn) set({ needsSignIn: true });
  }, delay);
}

/** Stop syncing on this device. The copy in Drive stays unless `erase` is set. */
export async function disconnect(erase: boolean): Promise<void> {
  if (erase) {
    const token = currentToken() ?? (await signIn());
    await new DriveStore(token).remove();
  }
  window.clearTimeout(timer);
  await revoke();
  await clearSyncState();
  set({ on: false, needsSignIn: false, lastAt: null, error: null, lastResult: null });
}
