import { useCallback, useRef, useState } from 'react';
import { eraseAt, hasInk, INK_COLORS, inkOpacity, NO_INK, noteAt, pathOf, strokeRuns, strokeWidth, toBar, type BarBox, type Ink, type InkColor } from '../music/ink';
import { loadPref, removePref, savePref } from '../store/settings';

export type InkTool = InkColor | 'text' | 'erase';

/** The pencil marks of a piece, saved with it, with undo. */
export function useInk(songId: string) {
  const [ink, setInk] = useState<Ink>(() => loadPref(`ink.${songId}`, NO_INK));
  const past = useRef<Ink[]>([]);
  const store = useCallback(
    (next: Ink) => {
      setInk(next);
      if (hasInk(next)) savePref(`ink.${songId}`, next);
      else removePref(`ink.${songId}`);
    },
    [songId],
  );
  const change = useCallback(
    (next: Ink) => {
      if (next === ink) return;
      past.current = [...past.current.slice(-49), ink];
      store(next);
    },
    [ink, store],
  );
  const undo = useCallback(() => {
    const before = past.current.pop();
    if (before) store(before);
  }, [store]);
  return { ink, change, undo, canUndo: past.current.length > 0 };
}

/** Draws the marks over the sheet, and takes new ones while a tool is chosen. */
export function InkLayer({ boxes, scale, ink, tool, onChange }: { boxes: BarBox[]; scale: number; ink: Ink; tool: InkTool | null; onChange?: (ink: Ink) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const draft = useRef<SVGPathElement>(null);
  const live = useRef<{ id: number; points: Array<{ x: number; y: number }> } | null>(null);
  const pen = useRef(false); // once a pen is used, fingers and the palm don't draw
  const lastInk = useRef<InkColor>('red');
  const [typing, setTyping] = useState<{ x: number; y: number } | null>(null);
  const latest = useRef(ink);
  latest.current = ink;
  if (tool && tool !== 'text' && tool !== 'erase' && tool !== 'mark') lastInk.current = tool;

  const point = (e: { clientX: number; clientY: number }) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const erase = (p: { x: number; y: number }) => {
    const next = eraseAt(latest.current, boxes, scale, p.x, p.y);
    if (next === latest.current) return;
    latest.current = next;
    onChange?.(next);
  };
  const down = (e: React.PointerEvent) => {
    if (!tool || live.current || e.button !== 0) return;
    if (e.pointerType === 'pen') pen.current = true;
    else if (e.pointerType === 'touch' && pen.current) return;
    e.preventDefault();
    e.stopPropagation();
    const p = point(e);
    if (tool === 'text') return setTyping(p);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // drawing still works while the pointer stays on the sheet
    }
    live.current = { id: e.pointerId, points: [p] };
    if (tool === 'erase') erase(p);
    else draft.current?.setAttribute('d', pathOf([p]));
  };
  const move = (e: React.PointerEvent) => {
    const l = live.current;
    if (!l || l.id !== e.pointerId) return;
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const ev of events.length ? events : [e.nativeEvent]) {
      const p = point(ev);
      const before = l.points[l.points.length - 1];
      if (Math.hypot(p.x - before.x, p.y - before.y) < 2) continue;
      l.points.push(p);
      if (tool === 'erase') erase(p);
    }
    if (tool !== 'erase') draft.current?.setAttribute('d', pathOf(l.points));
  };
  const up = (e: React.PointerEvent) => {
    const l = live.current;
    if (!l || l.id !== e.pointerId) return;
    live.current = null;
    draft.current?.setAttribute('d', '');
    if (e.type === 'pointercancel' || !tool || tool === 'erase' || tool === 'text') return;
    const p = l.points.flatMap((q) => toBar(boxes, scale, q.x, q.y) ?? []);
    if (p.length) onChange?.({ ...ink, strokes: [...ink.strokes, { c: tool, p }] });
  };
  const write = (t: string) => {
    const at = typing && toBar(boxes, scale, typing.x, typing.y);
    setTyping(null);
    if (at && t.trim()) onChange?.({ ...ink, notes: [...ink.notes, { c: lastInk.current, m: at[0], x: at[1], y: at[2], t: t.trim().slice(0, 80) }] });
  };
  const line = (c: InkColor) => ({ fill: 'none', stroke: INK_COLORS[c], strokeWidth: strokeWidth(c, scale), strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, opacity: inkOpacity(c) });
  const drawing = tool && tool !== 'erase' && tool !== 'text' ? tool : 'red';
  return (
    <>
      <svg
        ref={svg}
        className={`ink-layer ${tool ? `on ${tool === 'erase' ? 'erase' : ''}` : ''}`}
        role="img"
        aria-label={hasInk(ink) ? 'Your pencil marks' : undefined}
        aria-hidden={!hasInk(ink)}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onClick={(e) => tool && e.stopPropagation()}
      >
        {ink.strokes.map((s, i) => strokeRuns(s, boxes, scale).map((r, k) => <path key={`${i}.${k}`} d={pathOf(r.points)} {...line(s.c)} />))}
        {ink.notes.map((n, i) => {
          const p = noteAt(n, boxes, scale);
          return (
            p && (
              <text key={i} x={p.x} y={p.y} fill={INK_COLORS[n.c]} fontSize={1.6 * scale} fontWeight={600}>
                {n.t}
              </text>
            )
          );
        })}
        <path ref={draft} {...line(drawing)} />
      </svg>
      {typing && (
        <input
          className="ink-input"
          autoFocus
          maxLength={80}
          aria-label="Text on the sheet"
          placeholder="Write, then Enter"
          style={{ left: typing.x, top: typing.y - 1.4 * scale, fontSize: 1.5 * scale }}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') write(e.currentTarget.value);
            if (e.key === 'Escape') setTyping(null);
          }}
          onBlur={(e) => write(e.currentTarget.value)}
        />
      )}
    </>
  );
}

const TOOLS: Array<[InkTool, string, string]> = [
  ['red', '✎', 'Red pencil'],
  ['blue', '✎', 'Blue pencil'],
  ['green', '✎', 'Green pencil'],
  ['mark', '▬', 'Highlighter'],
  ['text', 'T', 'Write text'],
  ['erase', '⌫', 'Eraser'],
];

export function InkBar({ tool, onTool, ink, canUndo, onUndo, onClear, onMove, onDone }: { tool: InkTool; onTool: (t: InkTool) => void; ink: Ink; canUndo: boolean; onUndo: () => void; onClear: () => void; onMove: (by: number) => void; onDone: () => void }) {
  return (
    <div className="ink-bar" role="toolbar" aria-label="Pencil">
      {TOOLS.map(([t, icon, name]) => (
        <button key={t} className={`ink-tool ${tool === t ? 'on' : ''}`} aria-pressed={tool === t} aria-label={name} title={name} style={t in INK_COLORS ? { color: INK_COLORS[t as InkColor] } : undefined} onClick={() => onTool(t)}>
          {icon}
        </button>
      ))}
      <span className="divider" />
      <button className="btn small" disabled={!canUndo} onClick={onUndo}>
        Undo
      </button>
      <button className="btn small" disabled={!hasInk(ink)} onClick={() => window.confirm('Remove every mark from this piece?') && onClear()}>
        Clear all
      </button>
      <span className="divider" />
      <button className="btn small" onClick={() => onMove(-2)} aria-label="Two bars back">
        ◀
      </button>
      <button className="btn small" onClick={() => onMove(2)} aria-label="Two bars on">
        ▶
      </button>
      <span className="spacer" />
      <button className="btn small primary" onClick={onDone}>
        Done
      </button>
    </div>
  );
}
