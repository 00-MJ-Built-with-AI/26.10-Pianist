import { useEffect, useRef, useState, type ReactNode } from 'react';
import { resumeAudio } from '../audio/audio';
import { piano } from '../audio/piano';
import type { KeyKind } from '../engine/controllers';
import { inputHub } from '../input/hub';
import { addPracticeTime } from '../store/db';
import { useSettings } from '../store/settings';
import { Stage } from './stage';

/** Small pieces the tool screens share. */

export function ToolHead({ title, back = '← Exercises', onExit, children }: { title: string; back?: string; onExit: () => void; children?: ReactNode }) {
  return (
    <div className="section-head">
      <button className="btn ghost" onClick={onExit}>
        {back}
      </button>
      <h2>{title}</h2>
      {children}
    </div>
  );
}

/** A row of choices where one is on. */
export function Pick<T extends string | number | boolean>({ label, value, options, disabled, onChange }: { label?: string; value: T; options: Array<[T, string]>; disabled?: boolean; onChange: (v: T) => void }) {
  return (
    <div className="pick" role="group" aria-label={label}>
      {label && <span className="label">{label}</span>}
      {options.map(([v, text]) => (
        <button key={String(v)} className={`seg ${value === v ? 'on r' : ''}`} aria-pressed={value === v} disabled={disabled} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

/** A button that opens a small panel under it. */
export function Popover({ label, title, on, disabled, children }: { label: ReactNode; title: string; on?: boolean; disabled?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <div className="add-list" ref={box}>
      <button className={`btn toggle ${open || on ? 'on' : ''}`} disabled={disabled} aria-expanded={open} onClick={() => setOpen(!open)} title={title}>
        {label}
      </button>
      {open && (
        <div className="list-menu display-menu" role="dialog" aria-label={title}>
          <div className="list-menu-title">{title}</div>
          <div className="display-form">{children}</div>
        </div>
      )}
    </div>
  );
}

/** A dialog over the page; Escape or a click outside closes it. */
export function Dialog({ title, className = '', onClose, children }: { title: string; className?: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      closeRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      before?.focus?.();
    };
  }, []);
  return (
    <div className="modal-back" onClick={onClose}>
      <div className={`modal ${className}`} ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

/**
 * A piano keyboard that shows what is held, lights up `targets`, and can be played by touch or mouse.
 * `marks` colours keys (for example a friend's hands).
 */
export function Keys({ from = 48, to = 84, targets = [], marks, flats = false, height, silent = false }: { from?: number; to?: number; targets?: number[]; marks?: Map<number, KeyKind>; flats?: boolean; height?: number; silent?: boolean }) {
  const settings = useSettings();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<Stage | null>(null);
  const live = useRef({ targets, marks });
  live.current = { targets, marks };
  const fingers = useRef(new Map<number, number>());
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const stage = new Stage(canvas);
    stageRef.current = stage;
    stage.setSong(null, false);
    stage.setRange(from, to);
    stage.resize();
    let sig = '';
    const ro = new ResizeObserver(() => {
      stage.resize();
      sig = '';
    });
    ro.observe(canvas);
    let raf = 0;
    const tick = () => {
      const { targets: t, marks: m } = live.current;
      const held = new Map<number, KeyKind>(m);
      for (const p of inputHub.held.keys()) held.set(p, t.length ? (t.includes(p) ? 'good' : 'neutral') : 'good');
      const next = `${[...held].join()}|${t.join()}`;
      if (next !== sig) {
        sig = next;
        stage.draw({ beat: 0, now: performance.now(), bps: 1, marks: null, userHands: ['R', 'L'], showFalling: false, targets: t, held, flashes: [], waiting: false, loop: null, hideCues: false, display: { ...settings, showTargets: true, showKeyboard: true }, preferFlats: flats });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [settings, flats, from, to]);

  const pitchUnder = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return stageRef.current?.pitchAt(e.clientX - r.left, e.clientY - r.top) ?? null;
  };
  const down = (id: number, p: number, t: number) => {
    fingers.current.set(id, p);
    inputHub.noteOn({ pitch: p, velocity: 80, time: t, source: 'screen' });
  };
  const up = (id: number, t: number) => {
    const p = fingers.current.get(id);
    if (p === undefined) return;
    fingers.current.delete(id);
    inputHub.noteOff(p, t, 'screen');
  };
  return (
    <canvas
      ref={canvasRef}
      className="ear-keys"
      style={height ? { height } : undefined}
      aria-label="Piano keyboard"
      onPointerDown={(e) => {
        const p = pitchUnder(e);
        if (p === null) return;
        if (!silent) {
          void resumeAudio();
          void piano.load();
        }
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // not capturable; the key still sounds
        }
        down(e.pointerId, p, e.timeStamp);
      }}
      onPointerMove={(e) => {
        const before = fingers.current.get(e.pointerId);
        if (before === undefined) return;
        const p = pitchUnder(e);
        if (p === null || p === before) return;
        up(e.pointerId, e.timeStamp);
        down(e.pointerId, p, e.timeStamp);
      }}
      onPointerUp={(e) => up(e.pointerId, e.timeStamp)}
      onPointerCancel={(e) => up(e.pointerId, e.timeStamp)}
    />
  );
}

/** Runs `fn` every animation frame while `on`. */
export function useFrame(on: boolean, fn: (now: number) => void): void {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!on) return;
    let raf = requestAnimationFrame(function tick() {
      ref.current(performance.now());
      raf = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
  }, [on]);
}

/** Every key press while `on` (the newest callback is used). */
export function useNotes(on: boolean, fn: (n: import('../input/hub').PlayedNote) => void): void {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => (on ? inputHub.onNote((n) => ref.current(n)) : undefined), [on]);
}

/** Counts time spent in a tool as practice, while `active`. */
export function useToolTime(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const t0 = performance.now();
    return () => void addPracticeTime(Math.min(1800, (performance.now() - t0) / 1000)).catch(() => {});
  }, [active]);
}
