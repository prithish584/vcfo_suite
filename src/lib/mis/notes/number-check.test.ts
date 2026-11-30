import { describe, expect, it } from 'vitest';
import type { Fact } from './facts';
import { checkNumbers, findNumbers } from './number-check';

const facts: Fact[] = [
  { id: 'revenue', label: 'Revenue', value: 52416884, unit: 'inr' },
  { id: 'ebitda', label: 'EBITDA', value: 9767385.21, unit: 'inr' },
  { id: 'ebitda_pct', label: 'EBITDA margin', value: 18.63, unit: 'pct' },
  { id: 'line.Workspace.ebitda', label: 'Workspace EBITDA', value: -2140635, unit: 'inr' },
  { id: 'line.Workspace.ebitda_pct', label: 'Workspace margin', value: -44.37, unit: 'pct' },
  { id: 'customer.Client A.hours', label: 'Client A hours', value: 1240.4, unit: 'hours' },
  { id: 'salary.employees', label: 'People', value: 52, unit: 'count' },
  { id: 'change.ebitda_pct_pts', label: 'Margin change', value: -0.4, unit: 'pct' },
];

describe('findNumbers', () => {
  it('reads rupees, lakhs, crores, percent and hours with the precision written', () => {
    const f = findNumbers('Revenue ₹5.24 Cr, EBITDA Rs 97.7 L (18.6%), 1,240 h on Client A.');
    expect(f.map((x) => [x.unit, x.value])).toEqual([
      ['inr', 52400000],
      ['inr', 9770000],
      ['pct', 18.6],
      ['hours', 1240],
    ]);
    expect(f[0].tolerance).toBe(50000);
  });

  it('skips years and small bare numbers', () => {
    expect(findNumbers('In April 2026, on 30 April, 3 lines grew.')).toEqual([]);
  });
});

describe('checkNumbers', () => {
  it('passes a note whose numbers are all figures of the month, at the precision written', () => {
    expect(checkNumbers('EBITDA ₹97.7 L on revenue ₹5.24 Cr, a margin of 18.6%. Client A took 1,240 h of 52 people’s time.', facts)).toEqual({ ok: true, unmatched: [] });
  });

  it('accepts a loss written as a positive amount and a negative margin', () => {
    expect(checkNumbers('Workspace lost ₹21.4 L (-44%).', facts).ok).toBe(true);
  });

  it('accepts a margin change in points', () => {
    expect(checkNumbers('The margin slipped 0.4 pts.', facts).ok).toBe(true);
  });

  it('fails a note with a number that is not a figure of the month', () => {
    expect(checkNumbers('EBITDA ₹97.7 L, up from ₹80 L.', facts)).toEqual({ ok: false, unmatched: ['₹80 L'] });
    expect(checkNumbers('Margin was 21%.', facts)).toEqual({ ok: false, unmatched: ['21%'] });
  });
});
