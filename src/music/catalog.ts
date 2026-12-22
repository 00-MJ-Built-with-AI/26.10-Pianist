/**
 * The catalog: complete public-domain pieces, converted from Mutopia Project files by
 * tools/build-catalog.mjs. The list loads at once; a piece is downloaded when it is opened.
 */
import { songToMusicXml } from './musicxml';
import { finalizeSong, measureLength } from './song';
import { spellByMotion } from './spelling';
import type { Measure, Note, Song } from './types';

export interface CatalogEntry {
  id: string;
  title: string;
  composer: string;
  opus: string;
  level: number;
  key: number;
  timeSig: [number, number];
  bpm: number;
  bars: number;
  seconds: number;
  url: string;
}

/** One piece as stored: notes are pitch, 1/24 beats since the note before, length, velocity * 2 + right hand. */
export interface CatalogFile extends CatalogEntry {
  pickup: number;
  changes: Array<[measure: number, timeSig: [number, number]]>;
  notes: number[];
}

const UNIT = 24;
const FIELDS = 4;

export function catalogSong(file: CatalogFile): Song {
  const measures: Measure[] = [];
  const changes = new Map(file.changes);
  let sig = file.timeSig;
  let start = 0;
  // `bars` counts every bar here, the pickup included.
  for (let i = 0; i < file.bars; i++) {
    sig = changes.get(i) ?? sig;
    const length = i === 0 && file.pickup ? file.pickup : measureLength(sig);
    measures.push({ index: i, number: file.pickup ? i : i + 1, start, length });
    start += length;
  }
  const notes: Array<Omit<Note, 'id' | 'measure'>> = [];
  let at = 0;
  for (let i = 0; i < file.notes.length; i += FIELDS) {
    const [pitch, gap, dur, packed] = file.notes.slice(i, i + FIELDS);
    at += gap;
    notes.push({ pitch, start: at / UNIT, dur: dur / UNIT, hand: packed & 1 ? 'R' : 'L', velocity: packed >> 1 });
  }
  const song = finalizeSong({
    id: file.id,
    title: file.title,
    composer: file.opus ? `${file.composer} · ${file.opus}` : file.composer,
    level: file.level,
    bpm: file.bpm,
    timeSig: file.timeSig,
    keyFifths: file.key,
    pickup: file.pickup,
    notes: spellByMotion(notes, file.key),
    measures,
    source: 'catalog',
    createdAt: Date.now(),
  });
  if (file.changes.length) song.timeChanges = file.changes.map(([measure, timeSig]) => ({ measure, timeSig }));
  song.credit = { text: 'Mutopia Project (public domain)', url: file.url };
  song.scoreXml = songToMusicXml(song);
  return song;
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`The catalog could not be loaded (${res.status}).`);
  return res.json() as Promise<T>;
}

let index: Promise<CatalogEntry[]> | null = null;

export function loadCatalog(): Promise<CatalogEntry[]> {
  index ??= getJson<CatalogEntry[]>('/catalog/index.json').catch((err) => {
    index = null; // try again next time
    throw err;
  });
  return index;
}

export async function loadCatalogSong(id: string): Promise<Song> {
  return catalogSong(await getJson<CatalogFile>(`/catalog/${id}.json`));
}
