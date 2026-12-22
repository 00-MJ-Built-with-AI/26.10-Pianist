import { beforeEach, describe, expect, it } from 'vitest';
import { syncOnce, type LocalStore, type RemoteStore, type SyncFile, type SyncState } from './engine';
import { fingerprint, type Flat } from './merge';

class FakeDrive implements RemoteStore {
  text: string | null = null;
  version = 0;
  failPut = false;
  /** Runs once, right before the next tag check (another device saving at the same time). */
  between: (() => Promise<unknown>) | null = null;
  /** Runs once, right before the next upload lands. */
  beforePut: (() => Promise<unknown>) | null = null;
  async get() {
    return this.text === null ? null : { file: JSON.parse(this.text) as SyncFile, tag: String(this.version) };
  }
  async tag() {
    const run = this.between;
    this.between = null;
    await run?.();
    return this.text === null ? null : String(this.version);
  }
  async put(file: SyncFile) {
    const run = this.beforePut;
    this.beforePut = null;
    await run?.();
    if (this.failPut) throw new Error('offline');
    this.text = JSON.stringify(file);
    this.version++;
  }
}

class Device implements LocalStore {
  data: Flat = new Map();
  state: SyncState | null = null;
  constructor(private drive: FakeDrive) {}
  async read() {
    return new Map(this.data);
  }
  async write(changes: Array<[string, unknown]>) {
    for (const [k, v] of changes) {
      if (v === undefined) this.data.delete(k);
      else this.data.set(k, v);
    }
  }
  async loadState() {
    return this.state;
  }
  async saveState(s: SyncState) {
    this.state = JSON.parse(JSON.stringify(s)) as SyncState;
  }
  sync() {
    return syncOnce(this.drive, this);
  }
}

const day = (seconds: number, sessions = 1) => ({ date: '2026-12-20', seconds, sessions });
const DAY = 'rec|default|days|2026-12-20';
const BEST = 'rec|default|bests|ode|learn';
const seconds = (d: Device) => (d.data.get(DAY) as { seconds: number }).seconds;

let drive: FakeDrive;
let a: Device;
let b: Device;
beforeEach(() => {
  drive = new FakeDrive();
  a = new Device(drive);
  b = new Device(drive);
});

describe('sync', () => {
  it('brings two devices to the same data', async () => {
    a.data.set('song|1', { id: '1', title: 'One' });
    b.data.set('song|2', { id: '2', title: 'Two' });
    await a.sync();
    await b.sync();
    await a.sync();
    expect([...a.data.keys()].sort()).toEqual(['song|1', 'song|2']);
    expect([...b.data.keys()].sort()).toEqual(['song|1', 'song|2']);
    // Nothing left to do.
    const version = drive.version;
    expect(await a.sync()).toEqual({ received: 0, sent: 0 });
    expect(await b.sync()).toEqual({ received: 0, sent: 0 });
    expect(drive.version).toBe(version);
  });

  it('carries deletions over, but keeps something edited elsewhere since', async () => {
    a.data.set(BEST, { score: 50 });
    a.data.set('song|1', { id: '1', title: 'One' });
    a.data.set('song|2', { id: '2', title: 'Two' });
    await a.sync();
    await b.sync();
    a.data.delete('song|1');
    a.data.delete('song|2');
    b.data.set('song|2', { id: '2', title: 'Two, edited' });
    await a.sync();
    await b.sync();
    await a.sync();
    for (const d of [a, b]) {
      expect([...d.data.keys()].sort()).toEqual([BEST, 'song|2']);
      expect(d.data.get('song|2')).toEqual({ id: '2', title: 'Two, edited' });
    }
  });

  it('adds up practice time from both devices, once', async () => {
    a.data.set(DAY, day(600));
    await a.sync();
    await b.sync();
    a.data.set(DAY, day(900, 2));
    b.data.set(DAY, day(720, 2));
    await a.sync();
    await b.sync();
    await a.sync();
    await b.sync();
    expect(seconds(a)).toBe(600 + 300 + 120);
    expect(seconds(b)).toBe(1020);
  });

  it('does not count practice twice when an upload fails', async () => {
    a.data.set(DAY, day(600));
    await a.sync();
    await b.sync();
    a.data.set(DAY, day(900));
    await a.sync();
    b.data.set(DAY, day(700));
    drive.failPut = true;
    await expect(b.sync()).rejects.toThrow('offline');
    expect(seconds(b)).toBe(1000);
    await expect(b.sync()).rejects.toThrow('offline');
    drive.failPut = false;
    await b.sync();
    expect(seconds(b)).toBe(1000);
    await a.sync();
    expect(seconds(a)).toBe(1000);
  });

  it('keeps the better score', async () => {
    a.data.set(BEST, { score: 80 });
    await a.sync();
    await b.sync();
    a.data.set(BEST, { score: 85 });
    b.data.set(BEST, { score: 92 });
    await a.sync();
    await b.sync();
    await a.sync();
    expect(a.data.get(BEST)).toEqual({ score: 92 });
    expect(b.data.get(BEST)).toEqual({ score: 92 });
  });

  it('takes the settings in Drive on a new device, and the newest change afterwards', async () => {
    a.data.set('set|default|theme', 'light');
    await a.sync();
    b.data.set('set|default|theme', 'dark');
    await b.sync();
    expect(b.data.get('set|default|theme')).toBe('light');
    b.data.set('set|default|theme', 'contrast');
    await b.sync();
    await a.sync();
    expect(a.data.get('set|default|theme')).toBe('contrast');
  });

  it('takes in another device that saves at the same moment', async () => {
    a.data.set('song|0', { id: '0' });
    await a.sync();
    await b.sync();
    a.data.set('song|1', { id: '1' });
    b.data.set('song|2', { id: '2' });
    drive.between = () => b.sync();
    await a.sync();
    await b.sync();
    for (const d of [a, b]) expect([...d.data.keys()].sort()).toEqual(['song|0', 'song|1', 'song|2']);
  });

  it('loses nothing even when one upload overwrites another', async () => {
    a.data.set('song|0', { id: '0' });
    await a.sync();
    await b.sync();
    a.data.set('song|1', { id: '1' });
    b.data.set('song|2', { id: '2' });
    // B saves after A's last check, and A's upload replaces it.
    drive.beforePut = () => b.sync();
    await a.sync();
    await b.sync();
    await a.sync();
    for (const d of [a, b]) expect([...d.data.keys()].sort()).toEqual(['song|0', 'song|1', 'song|2']);
  });

  it('restores everything when the browser was cleared, instead of deleting it from Drive', async () => {
    a.data.set('song|1', { id: '1' });
    a.data.set(DAY, day(600));
    a.data.set('profile|default', { id: 'default', name: 'Me' });
    await a.sync();
    a.data = new Map([['profile|default', { id: 'default', name: 'Me' }]]); // the sync state survived
    await a.sync();
    expect(a.data.size).toBe(3);
    expect(seconds(a)).toBe(600);
  });

  it('starts again from this device when the copy in Drive was deleted', async () => {
    a.data.set('song|1', { id: '1' });
    await a.sync();
    drive.text = null;
    await a.sync();
    expect(a.data.size).toBe(1);
    expect(Object.keys((JSON.parse(drive.text!) as SyncFile).data)).toEqual(['song|1']);
  });

  it('removes a deleted player with all their data', async () => {
    a.data.set('profile|p-1', { id: 'p-1', name: 'Sam' });
    a.data.set('rec|p-1|sessions|x', { id: 'x' });
    await a.sync();
    await b.sync();
    a.data.clear();
    a.data.set('song|1', { id: '1' });
    b.data.set('rec|p-1|sessions|y', { id: 'y' });
    await a.sync();
    await b.sync();
    expect([...b.data.keys()]).toEqual(['song|1']);
  });

  it('combines lists and song looks changed on both devices', async () => {
    const LIST = 'rec|default|collections|c';
    a.data.set(LIST, { id: 'c', name: 'Mine', songIds: ['1'] });
    a.data.set('pref|default|songMeta', JSON.stringify({ one: { favorite: true } }));
    await a.sync();
    await b.sync();
    a.data.set(LIST, { id: 'c', name: 'Mine', songIds: ['1', '2'] });
    b.data.set(LIST, { id: 'c', name: 'Mine', songIds: ['1', '3'] });
    a.data.set('pref|default|songMeta', JSON.stringify({ one: { favorite: true }, two: { emoji: '🎵' } }));
    b.data.set('pref|default|songMeta', JSON.stringify({ one: { favorite: true }, three: { emoji: '🌙' } }));
    await a.sync();
    await b.sync();
    await a.sync();
    expect(new Set((a.data.get(LIST) as { songIds: string[] }).songIds)).toEqual(new Set(['1', '2', '3']));
    expect(Object.keys(JSON.parse(a.data.get('pref|default|songMeta') as string) as object).sort()).toEqual(['one', 'three', 'two']);
    expect(a.data).toEqual(b.data);
  });

  it('gives the same fingerprint whatever the order of the fields', () => {
    const long = 'x'.repeat(100);
    expect(fingerprint({ a: 1, b: long })).toBe(fingerprint({ b: long, a: 1 }));
    expect(fingerprint({ a: 1, b: long })).not.toBe(fingerprint({ a: 2, b: long }));
  });
});
