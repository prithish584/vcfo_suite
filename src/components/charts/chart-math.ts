import { CHART_DATA } from '@/components/charts/chart-theme';

/** Pure helpers behind the donut and the profit line (kept apart so the chart files only export components). */

export interface DonutItem {
  label: string;
  value: number;
  /** A colour of its own; without it the parts take the `data-*` colours in order. */
  color?: string;
  /** A second, smaller legend line under the label (the MIS band slices: their first names). */
  note?: string;
  /** The legend row's hover text, e.g. every name a band slice stands for. */
  title?: string;
  /** The colour of the figure on the ring; white (with a soft shadow) when left out. */
  textColor?: string;
}

export function donutParts(items: DonutItem[]) {
  const shown = items.filter((i) => i.value > 0);
  const total = shown.reduce((a, i) => a + i.value, 0);
  return {
    total,
    parts: shown.map((i, n) => ({ ...i, color: i.color ?? CHART_DATA[n % CHART_DATA.length], share: total ? i.value / total : 0 })),
    left: items.filter((i) => i.value <= 0),
  };
}

export type WaterfallStep = { label: string; value: number; kind: 'total' | 'delta' };

/** One point of the "revenue to profit" line: the running figure after the step, and how much the step moved it. */
export type ProfitPoint = { label: string; kind: 'total' | 'delta'; value: number; delta: number };

/**
 * The points of the "revenue to profit" line (owner, 1 Dec 2026: one line that rises on income and
 * falls on each cost, like a price chart). A `total` step sets the line to its own value; a
 * `delta` step moves it. `kept` is the last figure as a share of the first.
 */
export function profitLine(steps: WaterfallStep[]): { points: ProfitPoint[]; start: number; end: number; change: number; kept: number | null } {
  let running = 0;
  const points = steps.map((s, i) => {
    const before = i === 0 ? s.value : running;
    running = s.kind === 'total' ? s.value : running + s.value;
    return { label: s.label, kind: s.kind, value: running, delta: running - before };
  });
  const start = points[0]?.value ?? 0;
  const end = points.at(-1)?.value ?? 0;
  return { points, start, end, change: end - start, kept: start ? end / start : null };
}

/** Round axis steps that cover `min`..`max` (always including zero), about five lines. */
export function niceTicks(min: number, max: number, count = 5): number[] {
  const lo = Math.min(0, min);
  const hi = Math.max(0, max);
  const span = hi - lo || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((v) => v >= raw) ?? 10 * mag;
  const ticks: number[] = [];
  for (let v = Math.floor(lo / step) * step; v <= hi + step * 0.001; v += step) ticks.push(Math.round(v * 100) / 100);
  if (ticks.at(-1)! < hi) ticks.push(ticks.at(-1)! + step);
  return ticks;
}
