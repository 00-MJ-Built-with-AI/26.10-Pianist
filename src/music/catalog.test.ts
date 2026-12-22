import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { catalogSong, type CatalogEntry, type CatalogFile } from './catalog';
import { DIVISIONS } from './musicxml';

const read = <T>(name: string): T => JSON.parse(readFileSync(`public/catalog/${name}.json`, 'utf8')) as T;
const index = read<CatalogEntry[]>('index');

describe('catalog', () => {
  it('lists each piece once', () => {
    expect(new Set(index.map((e) => e.id)).size).toBe(index.length);
    expect(index.length).toBeGreaterThan(100);
  });

  it.each(index.map((e) => [`${e.title} (${e.id})`, e] as const))('%s', (_, entry) => {
    const song = catalogSong(read<CatalogFile>(entry.id));
    expect(song.notes.length).toBeGreaterThan(20);
    // Both hands play, and the music ends inside its last bar.
    expect(new Set(song.notes.map((n) => n.hand)).size).toBe(2);
    const last = song.measures[song.measures.length - 1];
    const end = Math.max(...song.notes.map((n) => n.start + n.dur));
    expect(end).toBeGreaterThan(last.start);
    // Every written bar is exactly full in both staves.
    const bars = song.scoreXml!.split('<measure ').slice(1);
    expect(bars.length).toBe(song.measures.length);
    bars.forEach((bar, i) => {
      for (const staff of [1, 2]) {
        let total = 0;
        for (const note of bar.match(/<note>.*?<\/note>/gs) ?? []) {
          if (note.includes('<chord/>') || !note.includes(`<staff>${staff}</staff>`)) continue;
          total += Number(/<duration>(\d+)<\/duration>/.exec(note)![1]);
        }
        expect(total, `bar ${i + 1} staff ${staff}`).toBe(Math.round(song.measures[i].length * DIVISIONS));
      }
    });
  });
});
