'use client';

import { DashBarChart } from '@/components/charts/DashBarChart';
import { waterfallRows, type WaterfallStep } from '@/components/charts/chart-math';
import { CHART_STATUS } from '@/components/charts/chart-theme';

/**
 * A waterfall (revenue → costs → EBITDA → PAT) on the shared bar chart: each bar sits on an
 * invisible base equal to the running total, rises for an addition and falls for a deduction;
 * `total` steps start from zero. Built from `DashBarChart` stacks so the axes, grid and tooltip
 * match every other chart.
 */

export function DashWaterfall({ steps, valueFormatter, height = 220 }: { steps: WaterfallStep[]; valueFormatter?: (v: string | number | undefined) => string; height?: number }) {
  return (
    <DashBarChart
      data={waterfallRows(steps)}
      categoryKey="label"
      height={height}
      valueFormatter={valueFormatter}
      series={[
        { key: 'base', label: ' ', color: 'transparent', stackId: 'w' },
        { key: 'total', label: 'Total', color: CHART_STATUS.active, stackId: 'w' },
        { key: 'up', label: 'Adds', color: CHART_STATUS.done, stackId: 'w' },
        { key: 'down', label: 'Takes away', color: CHART_STATUS.overdue, stackId: 'w' },
      ]}
    />
  );
}
