import { toTableRows } from '../../rows';
import type { DocCells, DocColumn, DocMeta, KeyValueItem } from '../../types';
import { DocFrame, DocHeader } from '../frame';
import { Callout, KeyValue, NotesBox } from '../parts';
import { DataTable } from '../table';

export type StatementDocProps = {
  meta: DocMeta;
  /** The party details box (name, GSTIN, address, ...). */
  party: { title?: string; items: readonly KeyValueItem[] };
  /** The ledger columns. */
  columns: readonly DocColumn[];
  rows: readonly DocCells[];
  totals?: DocCells;
  /** The closing balance call-out, such as { label: 'Total outstanding', value: '₹ 12,50,000' }. */
  balance?: { label: string; value: string };
  notes?: readonly string[];
};

/** A statement: header, the party box, the ledger table, the balance call-out and notes. A4 portrait. */
export function StatementDoc({ meta, party, columns, rows, totals, balance, notes }: StatementDocProps) {
  return (
    <DocFrame title={meta.title} header={<DocHeader {...meta} />} runningTitle={[meta.title, meta.client].filter(Boolean).join(' · ')}>
      <KeyValue title={party.title ?? 'Party details'} items={party.items} />
      <DataTable columns={columns} rows={toTableRows(columns, { rows, totals })} />
      {balance ? <Callout label={balance.label} value={balance.value} /> : null}
      {notes?.length ? <NotesBox notes={notes} /> : null}
    </DocFrame>
  );
}
