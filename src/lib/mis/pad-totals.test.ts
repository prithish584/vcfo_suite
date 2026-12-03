import { describe, expect, it } from 'vitest';
import { padToTotals, trailingTotals } from './pad-totals';

type Row = { label: string; kind?: string };
const blank = (): Row => ({ label: '' });
const labels = (rows: Row[]) => rows.map((r) => r.label);

describe('padToTotals', () => {
  it('puts blank rows between the body and the trailing totals', () => {
    const rows: Row[] = [{ label: 'A' }, { label: 'B' }, { label: 'Total', kind: 'total' }];
    expect(labels(padToTotals(rows, 6, blank))).toEqual(['A', 'B', '', '', '', 'Total']);
  });

  it('moves the closing subtotal and total together, and leaves a summary row in the middle where it stands', () => {
    const rows: Row[] = [{ label: 'EBITDA', kind: 'subtotal' }, { label: 'A' }, { label: 'Charged', kind: 'subtotal' }, { label: 'Total', kind: 'total' }];
    expect(trailingTotals(rows)).toBe(2);
    expect(labels(padToTotals(rows, 6, blank))).toEqual(['EBITDA', 'A', '', '', 'Charged', 'Total']);
  });

  it('stops at a rest row, as the full client table has one between its subtotal and its total', () => {
    const rows: Row[] = [{ label: 'A' }, { label: 'Charged', kind: 'subtotal' }, { label: 'Other', kind: 'rest' }, { label: 'Total', kind: 'total' }];
    expect(labels(padToTotals(rows, 5, blank))).toEqual(['A', 'Charged', 'Other', '', 'Total']);
  });

  it('ends a table with no total in blank rows, and leaves a long table as it is', () => {
    expect(labels(padToTotals([{ label: 'A' }], 3, blank))).toEqual(['A', '', '']);
    const long: Row[] = [{ label: 'A' }, { label: 'B' }, { label: 'T', kind: 'total' }];
    expect(padToTotals(long, 2, blank)).toEqual(long);
  });

  it('puts the totals of tables of different lengths on the same row', () => {
    const a: Row[] = [{ label: 'A' }, { label: 'T', kind: 'total' }];
    const b: Row[] = [{ label: 'A' }, { label: 'B' }, { label: 'C' }, { label: 'T', kind: 'total' }];
    const n = Math.max(a.length, b.length);
    expect(padToTotals(a, n, blank).findIndex((r) => r.kind === 'total')).toBe(padToTotals(b, n, blank).findIndex((r) => r.kind === 'total'));
  });
});
