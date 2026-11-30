import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { donutParts, waterfallRows } from './chart-math';
import { DashDonutChart } from './DashDonutChart';

describe('donutParts', () => {
  it('keeps positive parts in the ring with their share and lists the rest apart', () => {
    const out = donutParts([
      { label: 'BSS', value: 300 },
      { label: 'TA', value: 100 },
      { label: 'Workspace', value: -50 },
    ]);
    expect(out.total).toBe(400);
    expect(out.parts.map((p) => [p.label, p.share])).toEqual([
      ['BSS', 0.75],
      ['TA', 0.25],
    ]);
    expect(out.parts[0].color).toBe('oklch(var(--data-1))');
    expect(out.left.map((p) => p.label)).toEqual(['Workspace']);
  });
});

describe('DashDonutChart', () => {
  it('shows each part with its share and formatted value, and the total in the centre', () => {
    render(<DashDonutChart items={[{ label: 'BSS', value: 300 }, { label: 'TA', value: 100 }]} valueFormatter={(v) => `₹${v}`} />);
    expect(screen.getByText('₹400')).toBeTruthy();
    expect(screen.getByText('75%')).toBeTruthy();
    expect(screen.getByText('₹100')).toBeTruthy();
  });
});

describe('waterfallRows', () => {
  it('stacks each step on the running total: totals from zero, deductions hang down', () => {
    const rows = waterfallRows([
      { label: 'Revenue', value: 1000, kind: 'total' },
      { label: 'Direct', value: -600, kind: 'delta' },
      { label: 'Overheads', value: -100, kind: 'delta' },
      { label: 'EBITDA', value: 300, kind: 'total' },
      { label: 'Other income', value: 20, kind: 'delta' },
    ]);
    expect(rows).toEqual([
      { label: 'Revenue', base: 0, up: 0, down: 0, total: 1000 },
      { label: 'Direct', base: 400, up: 0, down: 600, total: 0 },
      { label: 'Overheads', base: 300, up: 0, down: 100, total: 0 },
      { label: 'EBITDA', base: 0, up: 0, down: 0, total: 300 },
      { label: 'Other income', base: 300, up: 20, down: 0, total: 0 },
    ]);
  });
});
