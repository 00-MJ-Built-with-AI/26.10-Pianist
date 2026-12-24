import type { Hand, Song } from '../music/types';

/** Messages between two players, the shared clock, and how a piece played together is judged. */
export type Together = 'duet' | 'challenge';

export interface Round {
  id: string;
  songId: string;
  title: string;
  kind: Together;
  /** Hands of the person who proposed the round; the other one gets the rest (in a challenge, both play both). */
  hands: Hand[];
  rate: number;
}

export interface PartResult {
  score: number;
  hit: number;
  total: number;
  extra: number;
  /** Average distance from the beat, in ms. */
  off: number;
}

export type Msg =
  | { k: 'hi'; name: string }
  | { k: 'on'; p: number; v: number }
  | { k: 'off'; p: number }
  | { k: 'ped'; d: boolean }
  | { k: 'ping'; t: number }
  | { k: 'pong'; t: number; at: number }
  | { k: 'chat'; text: string }
  | { k: 'round'; round: Round }
  | { k: 'need'; songId: string }
  | { k: 'part'; id: string; i: number; n: number; s: string }
  | { k: 'ready'; id: string }
  | { k: 'go'; id: string; at: number }
  | { k: 'stop' }
  | { k: 'result'; id: string; r: PartResult };

const n = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : null);
const t = (v: unknown, most: number) => (typeof v === 'string' ? v.slice(0, most) : null);
const idOf = (v: unknown) => (typeof v === 'string' && /^[\w.:-]{1,120}$/.test(v) ? v : null);

/** Checks a message from the other side; anything unexpected is dropped. */
export function readMsg(data: unknown): Msg | null {
  if (typeof data !== 'string' || data.length > 40_000) return null;
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(data) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!o || typeof o !== 'object') return null;
  const p = n(o.p, 21, 108);
  const at = n(o.at, 0, 1e13);
  const id = idOf(o.id);
  switch (o.k) {
    case 'hi':
      return { k: 'hi', name: t(o.name, 40) ?? '' };
    case 'on': {
      const v = n(o.v, 1, 127);
      return p !== null && v !== null ? { k: 'on', p: Math.round(p), v: Math.round(v) } : null;
    }
    case 'off':
      return p !== null ? { k: 'off', p: Math.round(p) } : null;
    case 'ped':
      return { k: 'ped', d: o.d === true };
    case 'ping':
    case 'pong': {
      const s = n(o.t, 0, 1e13);
      if (s === null) return null;
      return o.k === 'ping' ? { k: 'ping', t: s } : at !== null ? { k: 'pong', t: s, at } : null;
    }
    case 'chat': {
      const text = t(o.text, 500)?.trim();
      return text ? { k: 'chat', text } : null;
    }
    case 'round': {
      const r = (o.round ?? {}) as Record<string, unknown>;
      const rid = idOf(r.id);
      const songId = idOf(r.songId);
      const rate = n(r.rate, 0.25, 1.5);
      const hands = (['R', 'L'] as const).filter((h) => Array.isArray(r.hands) && r.hands.includes(h));
      if (!rid || !songId || rate === null || !hands.length || (r.kind !== 'duet' && r.kind !== 'challenge')) return null;
      return { k: 'round', round: { id: rid, songId, title: t(r.title, 200) ?? '', kind: r.kind, hands, rate } };
    }
    case 'need': {
      const songId = idOf(o.songId);
      return songId ? { k: 'need', songId } : null;
    }
    case 'part': {
      const i = n(o.i, 0, 999);
      const count = n(o.n, 1, 1000);
      const s = t(o.s, 20_000);
      return id && i !== null && count !== null && s !== null && Number.isInteger(i) && Number.isInteger(count) && i < count ? { k: 'part', id, i, n: count, s } : null;
    }
    case 'ready':
      return id ? { k: 'ready', id } : null;
    case 'go':
      return id && at !== null ? { k: 'go', id, at } : null;
    case 'stop':
      return { k: 'stop' };
    case 'result': {
      const r = (o.r ?? {}) as Record<string, unknown>;
      return id ? { k: 'result', id, r: { score: Math.round(n(r.score, 0, 100) ?? 0), hit: n(r.hit, 0, 1e6) ?? 0, total: n(r.total, 0, 1e6) ?? 0, extra: n(r.extra, 0, 1e6) ?? 0, off: n(r.off, 0, 5000) ?? 0 } } : null;
    }
    default:
      return null;
  }
}

export const PART = 12_000;
export function split(id: string, s: string): Msg[] {
  const count = Math.max(1, Math.ceil(s.length / PART));
  return Array.from({ length: count }, (_, i) => ({ k: 'part' as const, id, i, n: count, s: s.slice(i * PART, (i + 1) * PART) }));
}

/** Puts the parts of a long text together again; returns it once complete. */
export class Joiner {
  private id = '';
  private parts: string[] = [];
  private got = 0;
  add(m: Extract<Msg, { k: 'part' }>): string | null {
    if (m.id !== this.id || m.n !== this.parts.length) {
      this.id = m.id;
      this.parts = Array.from({ length: m.n }, () => '');
      this.got = 0;
    }
    if (!this.parts[m.i]) this.got++;
    this.parts[m.i] = m.s;
    if (this.got < m.n) return null;
    const all = this.parts.join('');
    this.id = '';
    this.parts = [];
    return all;
  }
}

/** The difference between the two computers' clocks, from the quickest round trips. */
export class SharedClock {
  private samples: Array<{ trip: number; offset: number }> = [];
  /** `sent` and `now` on this clock, `at` on the other one (all ms). */
  add(sent: number, at: number, now: number): void {
    this.samples = [...this.samples.slice(-19), { trip: now - sent, offset: at - (sent + now) / 2 }];
  }
  private best() {
    return [...this.samples].sort((a, b) => a.trip - b.trip).slice(0, 3);
  }
  get count(): number {
    return this.samples.length;
  }
  /** Milliseconds one way, as it usually is. */
  get delay(): number | null {
    if (!this.samples.length) return null;
    const trips = this.samples.map((s) => s.trip).sort((a, b) => a - b);
    return trips[Math.floor(trips.length / 2)] / 2;
  }
  toMine(theirs: number): number {
    const b = this.best();
    return theirs - (b.length ? b.reduce((a, s) => a + s.offset, 0) / b.length : 0);
  }
}

export const other = (round: Round): Hand[] => (round.kind === 'challenge' ? ['R', 'L'] : (['R', 'L'] as Hand[]).filter((h) => !round.hands.includes(h)));
export const mineOf = (round: Round, proposed: boolean): Hand[] => (round.kind === 'challenge' ? ['R', 'L'] : proposed ? round.hands : other(round));
/** Real time per beat, in ms. */
export const beatMs = (song: Song, rate: number) => 60_000 / (song.bpm * rate);
/** Beats of counting in: one full bar. */
export const countIn = (song: Song) => (song.timeSig[0] * 4) / song.timeSig[1];

const WINDOW = 280; // ms either side

/** Compares what was played (ms from the first beat) with the notes of the player's own hands. */
export function judge(song: Song, hands: Hand[], rate: number, played: Array<{ pitch: number; at: number }>): PartResult {
  const ms = beatMs(song, rate);
  const wanted = song.notes.filter((x) => hands.includes(x.hand)).map((x) => ({ pitch: x.pitch, at: x.start * ms }));
  const free = [...played].sort((a, b) => a.at - b.at).map((x) => ({ ...x, used: false }));
  let hit = 0;
  let off = 0;
  let good = 0;
  for (const w of wanted.sort((a, b) => a.at - b.at)) {
    let best: (typeof free)[number] | null = null;
    for (const f of free) if (!f.used && f.pitch === w.pitch && Math.abs(f.at - w.at) <= WINDOW && (!best || Math.abs(f.at - w.at) < Math.abs(best.at - w.at))) best = f;
    if (!best) continue;
    best.used = true;
    const d = Math.abs(best.at - w.at);
    hit++;
    off += d;
    // Within 60 ms counts in full; further away counts less, down to half.
    good += 1 - 0.5 * Math.max(0, (d - 60) / (WINDOW - 60));
  }
  const extra = free.filter((f) => !f.used).length;
  const total = wanted.length;
  return { score: total ? Math.round(100 * Math.max(0, good - extra * 0.5) / total) : 0, hit, total, extra, off: hit ? Math.round(off / hit) : 0 };
}
