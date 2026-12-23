/**
 * Pencil marks on the sheet music. Every point is kept as a bar, a position within that bar and a
 * height in staff units, so marks stay on their notes when the sheet is zoomed, re-flowed or printed.
 */
export type InkColor = 'red' | 'blue' | 'green' | 'mark';

/** Colours that read on dark, light and printed sheets. */
export const INK_COLORS: Record<InkColor, string> = { red: '#e5484d', blue: '#3b82f6', green: '#1f9d63', mark: '#ffd43b' };

export interface Stroke {
  c: InkColor;
  /** bar, x (0–1 across the bar), y (staff spaces below the top line), and so on. */
  p: number[];
}

export interface InkNote {
  c: InkColor;
  m: number;
  x: number;
  y: number;
  t: string;
}

export interface Ink {
  strokes: Stroke[];
  notes: InkNote[];
}

export const NO_INK: Ink = { strokes: [], notes: [] };
export const hasInk = (i: Ink) => i.strokes.length + i.notes.length > 0;

/** A bar on the drawn sheet, in pixels: all staves of its system, with a margin above and below. */
export interface BarBox {
  x: number;
  w: number;
  y: number;
  h: number;
  page: number;
}

export const BAR_MARGIN = 18;

/** What the notation library's layout looks like here (only the parts used). */
interface Placed {
  PositionAndShape: { AbsolutePosition: { x: number; y: number }; Size: { width: number } };
  ParentMusicSystem?: { Parent?: unknown };
}

export function barBoxes(list: unknown, pages: unknown, scale: number): BarBox[] {
  return (list as Placed[][]).map((staves) => {
    const present = staves.filter((m) => m);
    if (!present.length) return { x: 0, w: 0, y: 0, h: 0, page: 0 };
    const ps = present[0].PositionAndShape;
    const ys = present.map((m) => m.PositionAndShape.AbsolutePosition.y);
    const top = Math.min(...ys) * scale;
    const bottom = (Math.max(...ys) + 4) * scale;
    return { x: ps.AbsolutePosition.x * scale, w: ps.Size.width * scale, y: top - BAR_MARGIN, h: bottom - top + 2 * BAR_MARGIN, page: Math.max(0, (pages as unknown[]).indexOf(present[0].ParentMusicSystem?.Parent)) };
  });
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** The bar nearest to a point on the sheet, and where in it. */
export function toBar(boxes: BarBox[], scale: number, x: number, y: number): [number, number, number] | null {
  let best = -1;
  let far = Infinity;
  boxes.forEach((b, i) => {
    if (!b.w) return;
    const dx = Math.max(b.x - x, 0, x - (b.x + b.w));
    const dy = Math.max(b.y - y, 0, y - (b.y + b.h));
    const d = dx + dy * 4;
    if (d < far) {
      far = d;
      best = i;
    }
  });
  if (best < 0) return null;
  const b = boxes[best];
  return [best, r3((x - b.x) / b.w), r3((y - b.y - BAR_MARGIN) / scale)];
}

const place = (b: BarBox, scale: number, x: number, y: number) => ({ x: b.x + x * b.w, y: b.y + BAR_MARGIN + y * scale });

/** A stroke as runs of points; it breaks where the sheet moves to another line or page. */
export function strokeRuns(s: Stroke, boxes: BarBox[], scale: number): Array<{ page: number; points: Array<{ x: number; y: number }> }> {
  const out: Array<{ page: number; points: Array<{ x: number; y: number }> }> = [];
  let last: BarBox | null = null;
  for (let i = 0; i + 2 < s.p.length; i += 3) {
    const b = boxes[s.p[i]];
    if (!b?.w) continue;
    if (!last || last.page !== b.page || Math.abs(last.y - b.y) > 2) out.push({ page: b.page, points: [] });
    last = b;
    out[out.length - 1].points.push(place(b, scale, s.p[i + 1], s.p[i + 2]));
  }
  return out;
}

const f1 = (v: number) => v.toFixed(1);

/** A smooth SVG path through the points; a single point becomes a dot. */
export function pathOf(points: Array<{ x: number; y: number }>): string {
  if (!points.length) return '';
  const [a] = points;
  if (points.length === 1) return `M${f1(a.x)} ${f1(a.y)}l0.1 0`;
  let d = `M${f1(a.x)} ${f1(a.y)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    const q = points[i + 1];
    d += `Q${f1(p.x)} ${f1(p.y)} ${f1((p.x + q.x) / 2)} ${f1((p.y + q.y) / 2)}`;
  }
  const z = points[points.length - 1];
  return `${d}L${f1(z.x)} ${f1(z.y)}`;
}

export const strokeWidth = (c: InkColor, scale: number) => (c === 'mark' ? 1.3 : 0.22) * scale;
export const inkOpacity = (c: InkColor) => (c === 'mark' ? 0.4 : 1);
export const noteAt = (n: InkNote, boxes: BarBox[], scale: number) => (boxes[n.m]?.w ? { ...place(boxes[n.m], scale, n.x, n.y), page: boxes[n.m].page } : null);

/** Removes what the eraser touches. */
export function eraseAt(ink: Ink, boxes: BarBox[], scale: number, x: number, y: number): Ink {
  const reach = 0.8 * scale;
  const near = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const k = dx || dy ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy))) : 0;
    return Math.hypot(a.x + k * dx - x, a.y + k * dy - y);
  };
  const strokes = ink.strokes.filter((s) => !strokeRuns(s, boxes, scale).some(({ points }) => points.some((p, i) => near(p, points[i + 1] ?? p) < reach + strokeWidth(s.c, scale) / 2)));
  const notes = ink.notes.filter((n) => {
    const p = noteAt(n, boxes, scale);
    return !p || x < p.x - reach || x > p.x + n.t.length * scale * 0.95 + reach || Math.abs(y - p.y) > scale * 1.4;
  });
  return strokes.length === ink.strokes.length && notes.length === ink.notes.length ? ink : { strokes, notes };
}

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** The marks of one printed page, as SVG. */
export function inkSvg(ink: Ink, boxes: BarBox[], scale: number, page: number): string {
  const lines = ink.strokes.flatMap((s) =>
    strokeRuns(s, boxes, scale)
      .filter((r) => r.page === page)
      .map((r) => `<path d="${pathOf(r.points)}" fill="none" stroke="${INK_COLORS[s.c]}" stroke-width="${f1(strokeWidth(s.c, scale))}" stroke-linecap="round" stroke-linejoin="round" opacity="${inkOpacity(s.c)}"/>`),
  );
  const words = ink.notes.flatMap((n) => {
    const p = noteAt(n, boxes, scale);
    return p?.page === page ? [`<text x="${f1(p.x)}" y="${f1(p.y)}" fill="${INK_COLORS[n.c]}" font-family="sans-serif" font-weight="600" font-size="${f1(1.6 * scale)}">${escape(n.t)}</text>`] : [];
  });
  return `<g>${lines.join('')}${words.join('')}</g>`;
}
