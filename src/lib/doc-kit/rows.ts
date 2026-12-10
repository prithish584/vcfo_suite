import type { DocCells, DocColumn } from './types';

/**
 * SBC Document Kit — table rows as the PDF and the Excel both read them: data rows, group headings,
 * subtotals and a total. The helpers keep templates and sheet builders short.
 */
export type TableRow =
  | { type?: 'data'; cells: DocCells }
  | { type: 'subtotal' | 'total'; cells: DocCells }
  | { type: 'group'; label: string };

/** A block of rows under a group heading, with an optional subtotal. */
export type RowGroup = { label: string; rows: DocCells[]; subtotal?: DocCells };

/** Put "Total" (or `label`) in the first column when the totals do not already fill it. */
export function labelled(columns: readonly DocColumn[], totals: DocCells, label = 'Total'): DocCells {
  const first = columns[0]?.key;
  if (!first || (totals[first] !== undefined && totals[first] !== null && totals[first] !== '')) return totals;
  return { ...totals, [first]: label };
}

/** Plain rows, optional groups, and an optional total, as one list of table rows. */
export function toTableRows(
  columns: readonly DocColumn[],
  input: { rows?: readonly DocCells[]; groups?: readonly RowGroup[]; totals?: DocCells },
): TableRow[] {
  const out: TableRow[] = (input.rows ?? []).map((cells) => ({ type: 'data', cells }));
  for (const g of input.groups ?? []) {
    out.push({ type: 'group', label: g.label });
    for (const cells of g.rows) out.push({ type: 'data', cells });
    if (g.subtotal) out.push({ type: 'subtotal', cells: labelled(columns, g.subtotal, `Subtotal ${g.label}`) });
  }
  if (input.totals) out.push({ type: 'total', cells: labelled(columns, input.totals) });
  return out;
}

/** The default alignment of a column: figures right, everything else left. */
export function alignOf(c: DocColumn): 'left' | 'right' | 'center' {
  if (c.align) return c.align;
  return c.kind === 'money' || c.kind === 'number' || c.kind === 'pct' ? 'right' : 'left';
}
