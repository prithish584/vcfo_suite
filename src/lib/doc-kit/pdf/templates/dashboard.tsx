import { View } from '@react-pdf/renderer';
import { toTableRows } from '../../rows';
import type { DocMeta, KpiData } from '../../types';
import { DocFrame, DocHeader } from '../frame';
import { KpiRow } from '../kpi';
import { NotesBox, SectionBand } from '../parts';
import { DataTable } from '../table';
import type { ListSection } from './list';

export type DashboardDocProps = {
  meta: DocMeta;
  kpis: readonly KpiData[];
  /** Up to three tables, drawn side by side. More are drawn in further rows of three. */
  sections: readonly ListSection[];
  notes?: readonly string[];
};

const PER_ROW = 3;
const chunk = <T,>(items: readonly T[], n: number): T[][] => Array.from({ length: Math.ceil(items.length / n) }, (_, i) => items.slice(i * n, i * n + n));

/** A one-page landscape dashboard: header, KPI tiles, tables side by side in dense type, then notes. */
export function DashboardDoc({ meta, kpis, sections, notes }: DashboardDocProps) {
  return (
    <DocFrame title={meta.title} orientation="landscape" header={<DocHeader {...meta} />} runningTitle={[meta.title, meta.client].filter(Boolean).join(' · ')}>
      <KpiRow tiles={kpis} />
      {chunk(sections, PER_ROW).map((row, r) => (
        <View key={r} style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
          {row.map((sec) => (
            <View key={sec.title} style={{ flex: 1 }}>
              <SectionBand title={sec.title} right={sec.note} />
              <DataTable columns={sec.columns} rows={toTableRows(sec.columns, sec)} head="navy" density="dense" emptyText={sec.emptyText} />
            </View>
          ))}
        </View>
      ))}
      {notes?.length ? <NotesBox title="Notes" notes={notes} /> : null}
    </DocFrame>
  );
}
