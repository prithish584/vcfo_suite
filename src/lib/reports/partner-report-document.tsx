import { Text, View } from '@react-pdf/renderer';
import { COLOR, toTableRows, type DocColumn, type KpiData, type Tone } from '@/lib/doc-kit';
import { DataTable, DocFrame, DocHeader, KpiRow, SectionBand } from '@/lib/doc-kit/pdf';
import type { PartnerReportData, ReportNumber } from './partner-report';

/**
 * The monthly partner report as a PDF (G-21), on the SBC document kit. Same sections, same order
 * and the same numbers as the Reports page (`buildPartnerReport`).
 */
const TONES: Record<NonNullable<ReportNumber['tone']>, Tone> = { ok: 'positive', warn: 'warning', bad: 'danger' };
const KPIS_PER_ROW = 3;

const MANAGER_COLUMNS: DocColumn[] = [
  { key: 'name', label: 'Manager', width: 2.4 },
  { key: 'clients', label: 'Clients', kind: 'number' },
  { key: 'onTime', label: 'On time', align: 'right' },
  { key: 'overdue', label: 'Overdue', kind: 'number' },
  { key: 'daysToCoi', label: 'Days to COI', align: 'right' },
];

const RISK_COLUMNS: DocColumn[] = [
  { key: 'no', label: '#', width: 0.4, align: 'left' },
  { key: 'title', label: 'Risk', width: 3 },
  { key: 'company', label: 'Client', width: 2 },
];

function toKpi(n: ReportNumber): KpiData {
  const tone = n.tone ? TONES[n.tone] : undefined;
  return { label: n.k, value: String(n.v), tone, negative: n.tone === 'bad', icon: '#' };
}

export function PartnerReportDocument({ data, firmName, preparedOn }: { data: PartnerReportData; firmName: string; preparedOn: string }) {
  const title = 'Monthly partner report';
  const meta = { title, client: firmName, period: { label: data.monthLabel, lines: [`Prepared on ${preparedOn}`] } };
  const managers = data.managers.map((m) => ({ ...m }));
  const risks = data.risks.map((r, i) => ({ no: String(i + 1), title: r.title, company: r.companyName }));
  return (
    <DocFrame title={`${firmName} partner report · ${data.monthLabel}`} header={<DocHeader {...meta} />} runningTitle={`${title} · ${data.monthLabel}`}>
      <SectionBand title="The month in numbers" />
      <KpiRow tiles={data.numbers.map(toKpi)} perRow={KPIS_PER_ROW} />
      <SectionBand title="Clients" />
      <View style={{ backgroundColor: COLOR.card, border: `0.8pt solid ${COLOR.line}`, borderRadius: 5, padding: 8, marginBottom: 8 }}>
        <Text style={{ fontSize: 9, color: COLOR.ink }}>{data.clientLine}</Text>
      </View>
      <SectionBand title="Managers" />
      <DataTable columns={MANAGER_COLUMNS} rows={toTableRows(MANAGER_COLUMNS, { rows: managers })} emptyText="No manager yet" />
      <SectionBand title="Top risks" />
      <DataTable columns={RISK_COLUMNS} rows={toTableRows(RISK_COLUMNS, { rows: risks })} emptyText="None" />
    </DocFrame>
  );
}
