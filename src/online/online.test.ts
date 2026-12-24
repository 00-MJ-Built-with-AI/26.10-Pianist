import { describe, expect, it } from 'vitest';
import { builtinSongs } from '../music/library';
import { songFromText, songToText } from '../store/share';
import { makeCode, readCode, readSdp, writeSdp } from './invite';
import { beatMs, Joiner, judge, mineOf, readMsg, SharedClock, split, type Msg, type Round } from './protocol';

const print = Array.from({ length: 32 }, (_, i) => (i * 7 + 1).toString(16).padStart(2, '0').toUpperCase().slice(-2)).join(':');
const sdp = `v=0\r\na=candidate:1 1 udp 2113937151 0f3c-aa.local 50001 typ host generation 0\r\na=candidate:2 1 tcp 1518280447 10.0.0.2 9 typ host tcptype active\r\na=candidate:3 1 udp 1677729535 203.0.113.9 50002 typ srflx raddr 0.0.0.0 rport 0\r\na=ice-ufrag:aB+/\r\na=ice-pwd:abcdefghijklmnopqrstuv12\r\na=fingerprint:sha-256 ${print}\r\n`;

describe('invite codes', () => {
  it('carry everything needed, in a short text', () => {
    const code = makeCode(readSdp(sdp, 'invite'));
    expect(code.length).toBeLessThan(300);
    const back = readCode(`  Join me!\n${code.slice(0, 60)}\n${code.slice(60)} `, 'invite');
    expect(back).toEqual(readSdp(sdp, 'invite'));
    const again = writeSdp(back);
    expect(again).toContain(`a=fingerprint:sha-256 ${print}`);
    expect(again).toContain('203.0.113.9 50002 typ srflx');
    expect(again).not.toContain('tcp');
    expect(readSdp(again, 'invite')).toEqual(back);
  });
  it('refuse the wrong kind, damage and smuggled lines', () => {
    const code = makeCode(readSdp(sdp, 'answer'));
    expect(() => readCode(code, 'invite')).toThrow(/answer code/);
    expect(() => readCode(code.slice(0, 80), 'answer')).toThrow();
    expect(() => readCode('hello', 'answer')).toThrow();
    const evil = makeCode({ ...readSdp(sdp, 'invite'), ways: [{ type: 'host', prio: 1, ip: '1.1.1.1\r\na=x', port: 1 }] });
    expect(() => readCode(evil, 'invite')).toThrow();
  });
});

describe('messages', () => {
  it('pass when they make sense and are dropped when they don’t', () => {
    const ok: Msg[] = [{ k: 'on', p: 60, v: 90 }, { k: 'off', p: 60 }, { k: 'ped', d: true }, { k: 'chat', text: 'hi' }, { k: 'go', id: 'a', at: 5 }, { k: 'result', id: 'a', r: { score: 90, hit: 9, total: 10, extra: 0, off: 20 } }];
    for (const m of ok) expect(readMsg(JSON.stringify(m))).toEqual(m);
    for (const m of ['', 'x', 'null', '{}', '{"k":"on"}', '{"k":"on","p":"60","v":1}', '{"k":"chat","text":"  "}', '{"k":"round","round":{"id":"a"}}', '{"k":"part","id":"a","i":5,"n":2,"s":""}', '{"k":"need","songId":"../x y"}', 5]) expect(readMsg(m), String(m)).toBeNull();
    expect(readMsg('{"k":"on","p":500,"v":999}')).toEqual({ k: 'on', p: 108, v: 127 });
  });
  it('carry a whole piece in parts', () => {
    const song = { ...builtinSongs()[0], source: 'midi' as const };
    const j = new Joiner();
    const long = songToText(song) + ' '.repeat(30_000);
    const parts = split('s', long).map((m) => readMsg(JSON.stringify(m)) as Extract<Msg, { k: 'part' }>);
    expect(parts.length).toBeGreaterThan(2);
    const all = parts.map((m) => j.add(m));
    expect(all.slice(0, -1).every((x) => x === null)).toBe(true);
    expect(songFromText(all.at(-1)!).notes.length).toBe(song.notes.length);
  });
});

describe('playing together', () => {
  it('finds the other clock through uneven delays', () => {
    const c = new SharedClock();
    // The other clock is 5000 ms ahead; some trips are slow in one direction.
    for (const [go, back] of [[20, 20], [20, 180], [25, 22], [90, 20], [21, 20]]) c.add(1000, 1000 + go + 5000, 1000 + go + back);
    expect(Math.abs(c.toMine(9000) - 4000)).toBeLessThan(3);
    expect(c.delay).toBeLessThan(60);
  });
  it('shares out the hands', () => {
    const r: Round = { id: 'a', songId: 's', title: '', kind: 'duet', hands: ['R'], rate: 1 };
    expect([mineOf(r, true), mineOf(r, false)]).toEqual([['R'], ['L']]);
    expect(mineOf({ ...r, kind: 'challenge' }, false)).toEqual(['R', 'L']);
  });
  it('judges notes and timing of one’s own part', () => {
    const song = builtinSongs()[0];
    const ms = beatMs(song, 0.5);
    const right = song.notes.filter((n) => n.hand === 'R').map((n) => ({ pitch: n.pitch, at: n.start * ms }));
    expect(judge(song, ['R'], 0.5, right)).toMatchObject({ score: 100, hit: right.length, extra: 0, off: 0 });
    const late = judge(song, ['R'], 0.5, right.map((n) => ({ ...n, at: n.at + 150 })));
    expect(late.score).toBeGreaterThan(70);
    expect(late.score).toBeLessThan(90);
    expect(judge(song, ['R'], 0.5, [])).toMatchObject({ score: 0, hit: 0 });
    expect(judge(song, ['R', 'L'], 0.5, right).score).toBeLessThan(75);
    expect(judge(song, ['R'], 0.5, [...right, { pitch: 21, at: 0 }]).extra).toBe(1);
  });
});
