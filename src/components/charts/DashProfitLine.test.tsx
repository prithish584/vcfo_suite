import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { DashProfitLine } from './DashProfitLine';

const steps = [
  { label: 'Revenue', value: 4526384, kind: 'total' as const },
  { label: 'Direct', value: -1272734, kind: 'delta' as const },
  { label: 'Overheads', value: -617911, kind: 'delta' as const },
  { label: 'EBITDA', value: 2635739, kind: 'total' as const },
  { label: 'Other income', value: 40000, kind: 'delta' as const },
  { label: 'Tax', value: -725000, kind: 'delta' as const },
  { label: 'PAT', value: 1950739, kind: 'total' as const },
];
const lakh = (v: number) => `₹${(v / 1e5).toFixed(1)} L`;

describe('DashProfitLine', () => {
  it('heads with the last figure, how much fell from the first, and the share kept', () => {
    render(<DashProfitLine steps={steps} valueFormatter={lakh} />);
    expect(screen.getAllByText('₹19.5 L').length).toBeGreaterThan(0);
    expect(screen.getByText('▼ ₹25.8 L from revenue')).toBeTruthy();
    expect(screen.getByText('43.1% kept')).toBeTruthy();
  });

  it('marks each cost as a fall and each income as a rise, and labels every step', () => {
    render(<DashProfitLine steps={steps} valueFormatter={lakh} />);
    expect(screen.getByText('▼ ₹12.7 L')).toBeTruthy();
    expect(screen.getByText('▲ +₹0.4 L')).toBeTruthy();
    for (const s of steps) expect(screen.getAllByText(s.label).length).toBeGreaterThan(0);
  });

  it('shows the step change and running figure on hover', () => {
    render(<DashProfitLine steps={steps} valueFormatter={lakh} />);
    expect(screen.queryByTestId('profit-tooltip')).toBeNull();
    fireEvent.mouseEnter(screen.getByLabelText('Tax: ▼ ₹7.3 L, running ₹19.5 L'));
    expect(screen.getByText('▼ ₹7.3 L this step')).toBeTruthy();
    expect(screen.getByText('Running ₹19.5 L')).toBeTruthy();
  });
});
