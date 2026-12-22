/**
 * Merging two devices' data. Everything is a flat map of small records:
 *   song|<id>   profile|<id>   set|<profile>|<setting>   pref|<profile>|<name>   rec|<profile>|<store>|<key>
 * The last synced state (the "base") tells changes from deletions.
 */
export type Flat = Map<string, unknown>;
/** Fingerprints of the records at the last sync. */
export type Base = Record<string, string>;

/** JSON with sorted keys, so equal data always gives equal text. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map((x) => canonical(x ?? null)).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** Short records keep their text (practice days are added up from it); long ones become a 53-bit hash. */
export function fingerprint(v: unknown): string {
  const s = canonical(v);
  if (s.length <= 80) return s;
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `#${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}.${s.length}`;
}

export function fingerprints(data: Flat): Base {
  const out: Base = {};
  for (const [k, v] of data) out[k] = fingerprint(v);
  return out;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

function mergeDay(local: Obj, remote: Obj, base: string | undefined): Obj {
  let was: Obj | null = null;
  try {
    was = base ? (JSON.parse(base) as Obj) : null;
  } catch {
    was = null;
  }
  const n = (o: Obj, k: string) => Number(o[k] ?? 0);
  const field = (k: string) => (was ? n(remote, k) + Math.max(0, n(local, k) - n(was, k)) : Math.max(n(local, k), n(remote, k)));
  return { ...remote, seconds: field('seconds'), sessions: field('sessions') };
}

/** Preferences are JSON text: tables are combined, anything else takes the preferred side. */
function mergePref(key: string, prefer: unknown, other: unknown): unknown {
  try {
    const a = JSON.parse(String(prefer)) as unknown;
    const b = JSON.parse(String(other)) as unknown;
    if (Array.isArray(a) && Array.isArray(b) && [...a, ...b].every(isObj)) {
      const idOf = (x: Obj) => x.id ?? x.date;
      if ([...a, ...b].some((x) => idOf(x as Obj) === undefined)) return prefer;
      const seen = new Set(a.map((x) => idOf(x as Obj)));
      const all = [...a, ...b.filter((x) => !seen.has(idOf(x as Obj)))] as Obj[];
      if (key.includes('|highScores.')) return JSON.stringify(all.sort((x, y) => Number(y.points) - Number(x.points)).slice(0, 5));
      return JSON.stringify(all);
    }
    if (isObj(a) && isObj(b)) return JSON.stringify({ ...b, ...a });
  } catch {
    // not JSON
  }
  return prefer;
}

function resolve(key: string, local: unknown, remote: unknown, base: Base | null): unknown {
  // On a device's first sync, what is already in Drive wins; later, the change made here does.
  const [prefer, other] = base ? [local, remote] : [remote, local];
  if (key.startsWith('pref|')) return mergePref(key, prefer, other);
  if (!isObj(local) || !isObj(remote)) return prefer;
  if (/^rec\|[^|]*\|days\|/.test(key)) return mergeDay(local, remote, base?.[key]);
  if (/^rec\|[^|]*\|bests\|/.test(key)) return Number(local.score) >= Number(remote.score) ? local : remote;
  if (/^rec\|[^|]*\|collections\|/.test(key)) {
    const p = prefer as Obj;
    const ids = [...((p.songIds as string[]) ?? []), ...(((other as Obj).songIds as string[]) ?? [])];
    return { ...p, songIds: [...new Set(ids)] };
  }
  return prefer;
}

export function merge(local: Flat, remote: Flat, base: Base | null): Flat {
  const out: Flat = new Map();
  for (const key of new Set([...remote.keys(), ...local.keys()])) {
    const inL = local.has(key);
    const inR = remote.has(key);
    const l = local.get(key);
    const r = remote.get(key);
    const was = base?.[key];
    if (inL && inR) {
      const fl = fingerprint(l);
      const fr = fingerprint(r);
      if (fl === fr) out.set(key, l);
      else if (fl === was) out.set(key, r);
      else if (fr === was) out.set(key, l);
      else out.set(key, resolve(key, l, r, base));
    } else if (inL) {
      // Missing in Drive: deleted on another device, unless it is new or was changed here since.
      if (was === undefined || fingerprint(l) !== was) out.set(key, l);
    } else if (was === undefined || fingerprint(r) !== was) {
      out.set(key, r);
    }
  }
  // A player removed anywhere is removed with everything they had.
  const gone = new Set<string>();
  for (const key of new Set([...remote.keys(), ...local.keys()])) if (key.startsWith('profile|') && !out.has(key)) gone.add(key.slice('profile|'.length));
  if (gone.size) for (const key of [...out.keys()]) if (gone.has(profileOf(key) ?? '')) out.delete(key);
  return out;
}

/** The player a record belongs to (songs are shared). */
export function profileOf(key: string): string | null {
  const [kind, id] = key.split('|');
  return kind === 'song' ? null : id;
}

/** What has to be written to turn `from` into `to` (undefined = delete). */
export function changesBetween(from: Flat, to: Flat): Array<[string, unknown]> {
  const out: Array<[string, unknown]> = [];
  for (const [k, v] of to) if (!from.has(k) || (from.get(k) !== v && fingerprint(from.get(k)) !== fingerprint(v))) out.push([k, v]);
  for (const k of from.keys()) if (!to.has(k)) out.push([k, undefined]);
  return out;
}
