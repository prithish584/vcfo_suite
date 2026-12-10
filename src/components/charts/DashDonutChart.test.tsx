import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { donutParts, niceTicks, profitLine, ringTextFits } from './chart-math';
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
    render(
      <DashDonutChart
        items={[
          { label: 'BSS', value: 300 },
          { label: 'TA', value: 100 },
        ]}
        valueFormatter={(v) => `₹${v}`}
      />,
    );
    expect(screen.getByText('₹400')).toBeTruthy();
    expect(screen.getByText('75%')).toBeTruthy();
    expect(screen.getByText('₹100')).toBeTruthy();
  });

  it('with hideValues lists each part with its share only, so long labels have room', () => {
    render(
      <DashDonutChart
        items={[
          { label: 'Salaries - Consultants', value: 300 },
          { label: 'TA', value: 100 },
        ]}
        valueFormatter={(v) => `₹${v}`}
        hideValues
      />,
    );
    expect(screen.getByText('Salaries - Consultants').getAttribute('title')).toBe('Salaries - Consultants');
    expect(screen.getByText('75%')).toBeTruthy();
    expect(screen.queryByText('₹300')).toBeNull();
    expect(screen.getByText('₹400')).toBeTruthy();
  });

  it('with legendValue shows that figure in place of the share, while the slices stay proportional', () => {
    render(
      <DashDonutChart
        items={[
          { label: 'BSS', value: 0.6 },
          { label: 'TA', value: 0.2 },
        ]}
        legendValue={(v) => `${v * 100}% margin`}
        hideValues
      />,
    );
    expect(screen.getByText('60% margin')).toBeTruthy();
    expect(screen.getByText('20% margin')).toBeTruthy();
    expect(screen.queryByText('75%')).toBeNull();
  });
});

describe('profitLine', () => {
  it('runs from the first total through each step: totals set the line, deltas move it', () => {
    const out = profitLine([
      { label: 'Revenue', value: 1000, kind: 'total' },
      { label: 'Direct', value: -600, kind: 'delta' },
      { label: 'EBITDA', value: 400, kind: 'total' },
      { label: 'Other income', value: 20, kind: 'delta' },
      { label: 'PAT', value: 420, kind: 'total' },
    ]);
    expect(out.points).toEqual([
      { label: 'Revenue', kind: 'total', value: 1000, delta: 0 },
      { label: 'Direct', kind: 'delta', value: 400, delta: -600 },
      { label: 'EBITDA', kind: 'total', value: 400, delta: 0 },
      { label: 'Other income', kind: 'delta', value: 420, delta: 20 },
      { label: 'PAT', kind: 'total', value: 420, delta: 0 },
    ]);
    expect(out).toMatchObject({ start: 1000, end: 420, change: -580, kept: 0.42 });
  });
});

describe('niceTicks', () => {
  it('gives round steps that include zero and cover the range', () => {
    expect(niceTicks(1950739, 4526384)).toEqual([0, 1000000, 2000000, 3000000, 4000000, 5000000]);
    const loss = niceTicks(-120, 300);
    expect(loss[0]).toBeLessThanOrEqual(-120);
    expect(loss.at(-1)).toBeGreaterThanOrEqual(300);
    expect(loss).toContain(0);
  });
});

describe('ringTextFits (owner, 10 Dec 2026: a figure on the ring only where there is room)', () => {
  // The dashboard ring: 152px, 33px thick, its middle at 59.5px, 11px figures, a 2° gap.
  const r = 59.5;
  const gap = (2 / 360) * 2 * Math.PI * r;
  const at = (share: number, middle: number) => [share * 2 * Math.PI, middle * 2 * Math.PI] as const;

  it('fits a 7% share at half past seven, as on the client EBITDA donut', () => {
    const [sweep, angle] = at(0.073, 0.62);
    expect(ringTextFits('7.3%', 11, sweep, angle, r, 33, gap)).toBe(true);
  });

  it('leaves a 5% slice near twelve o’clock empty, and a long figure on a thin ring', () => {
    const [sweep, angle] = at(0.05, 0.925);
    expect(ringTextFits('5.0%', 11, sweep, angle, r, 33, gap)).toBe(false);
    const [wide, side] = at(0.4, 0.25);
    expect(ringTextFits('34.9%', 11, wide, side, r, 12, gap)).toBe(false);
  });
});
