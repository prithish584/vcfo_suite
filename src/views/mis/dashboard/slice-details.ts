import type { SectionModel, TableRow } from '@/lib/mis/section-views';
import { exact, hours } from '../format';

/** The section's table, whose rows the donut pop-up shows for the picked slice. */
export type SliceTable = { head: string[]; rows: TableRow[] };

/**
 * What a donut needs to open its pop-up (owner, 10 Dec 2026): the section's full table (every
 * column), `eyebrow` naming the view over the pop-up's title, and `noun` naming its rows ("clients").
 */
export type ChartDetails = { table: SliceTable; eyebrow?: string; noun?: [string, string] };

const NOUNS: Partial<Record<SectionModel['section'], [string, string]>> = { clients: ['client', 'clients'], lines: ['service line', 'service lines'] };

/** The pop-up's data for a section. Pure, so a server page can build it too. */
export function detailsOf(model: SectionModel): ChartDetails {
  return { table: { head: model.head, rows: model.rows }, eyebrow: `${model.title} · ${model.viewLabel}`, noun: NOUNS[model.section] ?? ['item', 'items'] };
}

/** A table row's name: its first cell. */
export const nameOf = (r: TableRow) => String(r.cells[0]?.value ?? '');

/** The table rows for the names, in the names' order (the slice's order: biggest or best first). Totals are never picked. */
export function rowsFor(table: SliceTable | undefined, names: string[]): TableRow[] {
  if (!table) return [];
  const plain = table.rows.filter((r) => r.kind !== 'total' && r.kind !== 'subtotal');
  return names.map((n) => plain.find((r) => nameOf(r) === n)).filter((r): r is TableRow => Boolean(r));
}

/** The group's total row: money and hours columns added up; a % column is left blank, since margins do not add. */
export function groupTotal(rows: TableRow[], columns: number): string[] {
  return Array.from({ length: columns }, (_, j) => {
    if (j === 0) return `Total (${rows.length})`;
    const cells = rows.map((r) => r.cells[j]);
    const kind = cells[0]?.format;
    if ((kind !== 'money' && kind !== 'hours') || cells.some((c) => c?.format !== kind || typeof c.value !== 'number')) return '';
    const sum = cells.reduce((t, c) => t + (c.value as number), 0);
    return kind === 'hours' ? hours(sum) : exact(sum);
  });
}
