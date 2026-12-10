import { View } from '@react-pdf/renderer';
import { toTableRows, type RowGroup } from '../../rows';
import type { DocCells, DocColumn, DocMeta, KpiData } from '../../types';
import { DocFrame, DocHeader } from '../frame';
import { KpiRow } from '../kpi';
import { NotesBox, SectionBand } from '../parts';
import { DataTable } from '../table';

/** One table of a list document: a band with a title, then the table. */
export type ListSection = {
  title: string;
  /** Small text on the right of the band, such as "12 invoices". */
  note?: string;
  columns: readonly DocColumn[];
  rows?: readonly DocCells[];
  /** Rows under group headings, each with an optional subtotal. */
  groups?: readonly RowGroup[];
  /** The total row; "Total" is added to the first column when it is empty. */
  totals?: DocCells;
  emptyText?: string;
};

export type ListDocProps = {
  meta: DocMeta;
  kpis?: readonly KpiData[];
  sections: readonly ListSection[];
  notes?: readonly string[];
  orientation?: 'portrait' | 'landscape';
};

/** A list document: header, an optional KPI row, then one or more tables (with groups, subtotals, a total) and notes. */
export function ListDoc({ meta, kpis, sections, notes, orientation = 'portrait' }: ListDocProps) {
  return (
    <DocFrame title={meta.title} orientation={orientation} header={<DocHeader {...meta} />} runningTitle={[meta.title, meta.client].filter(Boolean).join(' · ')}>
      {kpis?.length ? <KpiRow tiles={kpis} perRow={orientation === 'portrait' ? Math.min(kpis.length, 4) : undefined} /> : null}
      {sections.map((sec) => (
        <View key={sec.title}>
          <SectionBand title={sec.title} right={sec.note} />
          <DataTable columns={sec.columns} rows={toTableRows(sec.columns, sec)} emptyText={sec.emptyText} />
        </View>
      ))}
      {notes?.length ? <NotesBox notes={notes} /> : null}
    </DocFrame>
  );
}
