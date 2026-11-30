import type { ChartRow } from '@/components/charts/DashBarChart';
import { CHART_DATA } from '@/components/charts/chart-theme';

/** Pure helpers behind the donut and the waterfall (kept apart so the chart files only export components). */

export interface DonutItem {
  label: string;
  value: number;
}

export function donutParts(items: DonutItem[]) {
  const shown = items.filter((i) => i.value > 0);
  const total = shown.reduce((a, i) => a + i.value, 0);
  return {
    total,
    parts: shown.map((i, n) => ({ ...i, color: CHART_DATA[n % CHART_DATA.length], share: total ? i.value / total : 0 })),
    left: items.filter((i) => i.value <= 0),
  };
}

export type WaterfallStep = { label: string; value: number; kind: 'total' | 'delta' };

export function waterfallRows(steps: WaterfallStep[]): ChartRow[] {
  let running = 0;
  return steps.map((s) => {
    if (s.kind === 'total') {
      running = s.value;
      return { label: s.label, base: 0, up: 0, down: 0, total: s.value };
    }
    const from = running;
    running += s.value;
    return s.value >= 0
      ? { label: s.label, base: from, up: s.value, down: 0, total: 0 }
      : { label: s.label, base: running, up: 0, down: -s.value, total: 0 };
  });
}

