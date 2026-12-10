import { describe, expect, it } from 'vitest';
import { alignOf, labelled, toTableRows } from './rows';

const cols = [{ key: 'a', label: 'A' }, { key: 'n', label: 'N', kind: 'money' as const }];

describe('doc-kit rows', () => {
  it('labels a total in the first column only when it is empty', () => {
    expect(labelled(cols, { n: 1 })).toEqual({ n: 1, a: 'Total' });
    expect(labelled(cols, { a: 'Grand', n: 1 }).a).toBe('Grand');
  });

  it('orders rows, groups, subtotals and total', () => {
    const rows = toTableRows(cols, { rows: [{ a: 'x' }], groups: [{ label: 'G', rows: [{ a: 'y' }], subtotal: { n: 2 } }], totals: { n: 3 } });
    expect(rows.map((r) => r.type)).toEqual(['data', 'group', 'data', 'subtotal', 'total']);
  });

  it('aligns figures right and text left unless told', () => {
    expect(alignOf(cols[0])).toBe('left');
    expect(alignOf(cols[1])).toBe('right');
    expect(alignOf({ key: 'x', label: 'X', align: 'center' })).toBe('center');
  });
});
