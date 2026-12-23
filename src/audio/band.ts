import type { BandEvent, DrumKind } from '../music/band';
import { logAppSound } from './appSounds';
import { audioCtx, audioToPerf, bus } from './audio';

/** The band's instruments, made in the browser: drums, a bass and an electric piano. */

let noise: AudioBuffer | null = null;
const live = new Set<{ end: number; kill: (t: number) => void }>();

function noiseBuffer(c: AudioContext): AudioBuffer {
  if (!noise) {
    noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noise;
}

function track(end: number, gain: GainNode, sources: AudioScheduledSourceNode[]) {
  const now = audioCtx().currentTime;
  for (const v of live) if (v.end < now) live.delete(v);
  live.add({
    end,
    kill: (t) => {
      gain.gain.cancelScheduledValues(t);
      gain.gain.setTargetAtTime(0, t, 0.015);
      for (const s of sources) {
        try {
          s.stop(t + 0.1);
        } catch {
          // already stopped
        }
      }
    },
  });
}

function hiss(when: number, level: number, length: number, type: BiquadFilterType, freq: number, q = 0.7) {
  const c = audioCtx();
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  const f = c.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(level, when);
  g.gain.exponentialRampToValueAtTime(0.0006, when + length);
  src.connect(f).connect(g).connect(bus('band'));
  src.start(when, Math.random() * 0.5, length + 0.02);
  track(when + length, g, [src]);
}

function thump(when: number, level: number, from: number, to: number, length: number) {
  const c = audioCtx();
  const o = c.createOscillator();
  const g = c.createGain();
  o.frequency.setValueAtTime(from, when);
  o.frequency.exponentialRampToValueAtTime(to, when + length * 0.5);
  g.gain.setValueAtTime(level, when);
  g.gain.exponentialRampToValueAtTime(0.0008, when + length);
  o.connect(g).connect(bus('band'));
  o.start(when);
  o.stop(when + length + 0.02);
  track(when + length, g, [o]);
}

export function playDrum(drum: DrumKind, when: number, velocity: number): void {
  const v = (velocity / 100) ** 1.4;
  logAppSound(-1, audioToPerf(when));
  switch (drum) {
    case 'kick':
      thump(when, 0.8 * v, 130, 45, 0.24);
      break;
    case 'snare':
      hiss(when, 0.34 * v, 0.16, 'highpass', 1400);
      thump(when, 0.3 * v, 230, 160, 0.1);
      break;
    case 'hat':
      hiss(when, 0.12 * v, 0.045, 'highpass', 8000);
      break;
    case 'ride':
      hiss(when, 0.1 * v, 0.32, 'bandpass', 7200, 2.5);
      break;
    case 'rim':
      thump(when, 0.28 * v, 1750, 1500, 0.035);
      hiss(when, 0.12 * v, 0.02, 'bandpass', 2500, 3);
      break;
    case 'brush':
      hiss(when, 0.15 * v, 0.14, 'bandpass', 3200, 0.6);
      break;
    case 'crash':
      hiss(when, 0.16 * v, 1.1, 'highpass', 5200);
      break;
  }
}

export function playBandNote(kind: 'bass' | 'chord', pitch: number, when: number, dur: number, velocity: number): void {
  const c = audioCtx();
  logAppSound(pitch, audioToPerf(when));
  const f = 440 * 2 ** ((pitch - 69) / 12);
  const g = c.createGain();
  const v = (velocity / 100) ** 1.4;
  const end = when + dur;
  const oscs: OscillatorNode[] = [];
  const osc = (type: OscillatorType, freq: number, level: number, into: AudioNode) => {
    const o = c.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const og = c.createGain();
    og.gain.value = level;
    o.connect(og).connect(into);
    o.start(when);
    o.stop(end + 0.25);
    oscs.push(o);
  };
  if (kind === 'bass') {
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(900, when);
    lp.frequency.setTargetAtTime(320, when, 0.12);
    osc('triangle', f, 0.7, lp);
    osc('sawtooth', f, 0.16, lp);
    osc('sine', f * 2, 0.14, lp); // so small speakers carry it too
    lp.connect(g);
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(0.55 * v, when + 0.008);
    g.gain.setTargetAtTime(0.3 * v, when + 0.02, 0.3);
  } else {
    osc('sine', f, 0.7, g);
    osc('sine', f * 2, 0.18, g);
    osc('triangle', f * 1.003, 0.2, g);
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(0.16 * v, when + 0.01);
    g.gain.setTargetAtTime(0.06 * v, when + 0.03, 0.7);
  }
  g.gain.setTargetAtTime(0, end, 0.05);
  g.connect(bus('band'));
  track(end + 0.25, g, oscs);
}

export function playBandEvent(e: BandEvent, when: number, bps: number): void {
  if (e.kind === 'drum') playDrum(e.drum, when, e.velocity);
  else playBandNote(e.kind, e.pitch, when, Math.max(0.08, e.dur / bps), e.velocity);
}

export function stopBand(): void {
  if (!live.size) return;
  const t = audioCtx().currentTime;
  live.forEach((v) => v.kill(t));
  live.clear();
}
