import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SectionChart } from './SectionChart';

/** The section chart as the dashboard, Expand and the share page draw it. */
describe('SectionChart', () => {
  const margins = {
    kind: 'donut' as const,
    format: 'pct' as const,
    centreLabel: 'Firm margin',
    centre: 0.58123,
    items: [
      { label: 'Talent Acquisition', value: 0.6797 },
      { label: 'Advisory', value: 0.55 },
    ],
  };

  it("draws a margin donut with the firm margin in the centre and each item's own margin in the legend", () => {
    render(<SectionChart chart={margins} large />);
    expect(screen.getByText('Firm margin')).toBeTruthy();
    expect(screen.getByText('58.12%')).toBeTruthy();
    expect(screen.getByText('67.97%')).toBeTruthy();
    expect(screen.getByText('55.00%')).toBeTruthy();
    // Not the share of the slices' total (55%), and no rupee amount.
    expect(screen.queryByText('55%')).toBeNull();
    expect(screen.queryByText(/₹/)).toBeNull();
  });

  it('keeps a money donut on shares and amounts', () => {
    render(
      <SectionChart
        chart={{
          kind: 'donut',
          centreLabel: 'Total revenue',
          centre: 400,
          items: [
            { label: 'BSS', value: 300 },
            { label: 'TA', value: 100 },
          ],
        }}
        money={(v) => `₹${v}`}
        large
      />,
    );
    expect(screen.getByText('₹400')).toBeTruthy();
    expect(screen.getByText('75%')).toBeTruthy();
    expect(screen.getByText('₹300')).toBeTruthy();
  });
});
