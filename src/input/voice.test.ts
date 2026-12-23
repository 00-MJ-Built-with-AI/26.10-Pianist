import { describe, expect, it } from 'vitest';
import { clock, parseVideoLink } from '../music/videoLink';
import { parseVoice, spokenNumber } from './voice';

describe('voice commands', () => {
  it('understands the commands', () => {
    const act = (a: string) => ({ do: 'action', action: a });
    for (const [said, c] of [
      ['start', { do: 'start' }],
      ['please play', { do: 'start' }],
      ['Stop.', { do: 'stop' }],
      ['start again', act('restart')],
      ['from the top', act('restart')],
      ['a bit slower', act('slower')],
      ['speed up', act('faster')],
      ['next bar', act('nextBar')],
      ['go back', act('prevBar')],
      ['left hand', act('left')],
      ['both hands', act('both')],
      ['go to bar twenty four', { do: 'bar', bar: 24 }],
      ['start from bar 5', { do: 'bar', bar: 5 }],
      ['tempo 80%', { do: 'tempo', percent: 80 }],
      ['seventy five percent', { do: 'tempo', percent: 75 }],
      ['metronome off', act('metronome')],
    ] as const) expect(parseVoice(said), said).toEqual(c);
  });
  it('ignores ordinary talk', () => {
    for (const said of ['', 'hello', 'I was thinking we could start dinner at around seven', 'nice weather']) expect(parseVoice(said), said).toBeNull();
  });
  it('reads numbers', () => {
    expect(spokenNumber('a hundred and ten')).toBe(110);
    expect(spokenNumber('forty-two')).toBe(42);
    expect(spokenNumber('piano')).toBeNull();
  });
});

describe('video links', () => {
  it('finds the video in every kind of link', () => {
    const id = 'dQw4w9WgXcQ';
    for (const l of [id, `https://youtu.be/${id}`, `https://www.youtube.com/watch?v=${id}&list=x`, `youtube.com/shorts/${id}`, `https://m.youtube.com/embed/${id}?x=1`, `https://music.youtube.com/watch?v=${id}`]) expect(parseVideoLink(l), l).toEqual({ id, start: 0 });
    expect(parseVideoLink(`https://youtu.be/${id}?t=1m30s`)?.start).toBe(90);
    expect(parseVideoLink(`https://youtu.be/${id}?t=75`)?.start).toBe(75);
    for (const l of ['', 'hello', 'https://example.com/watch?v=dQw4w9WgXcQ', 'https://youtube.com/@name']) expect(parseVideoLink(l), l).toBeNull();
  });
  it('shows times', () => {
    expect(clock(0)).toBe('0:00.0');
    expect(clock(83.26)).toBe('1:23.2');
  });
});
