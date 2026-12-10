import { z } from 'zod';
import { toCsv, type DocCells, type DocColumn, type DocMeta, type KpiData } from '@/lib/doc-kit';
import { date } from '@/lib/doc-kit/format';
import type { ListSection } from '@/lib/doc-kit/pdf';

/**
 * Filing Status Report: the one description of a filings export, for the staff Filings page and the
 * client portal. The routes turn their rows into `ReportRow`s; this file counts, groups and words
 * them for the PDF, the Excel and the CSV alike.
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ROWS = 5000;
const MAX_FILTERS = 12;

const text = (max: number) => z.string().trim().max(max);
export const reportRowSchema = z.object({
  dueDate: z.string().regex(ISO_DATE),
  client: text(200),
  area: text(60),
  filing: text(200),
  period: text(60).nullable(),
  frequency: text(40),
  filedOn: z.string().regex(ISO_DATE).nullable(),
  reference: text(100).nullable(),
  /** The word the page shows ("Done", "Waiting", "Overdue"). The report words come from the dates. */
  status: text(40),
  proofFiles: z.number().int().min(0).max(9999),
});

/** The body of the staff export route. `fileKey` names the file: filings-<fileKey>.<ext>. */
export const reportRequestSchema = z.object({
  rows: z.array(reportRowSchema).max(MAX_ROWS),
  filters: z.array(text(120)).max(MAX_FILTERS).default([]),
  fyLabel: text(40).optional(),
  fileKey: z.string().regex(/^[A-Za-z0-9_-]{1,60}$/),
});

export type ReportRow = z.infer<typeof reportRowSchema>;
export type ReportOptions = { filters?: readonly string[]; fyLabel?: string };
export type ReportFormat = 'pdf' | 'xlsx' | 'csv';
export const REPORT_FORMATS: readonly ReportFormat[] = ['pdf', 'xlsx', 'csv'];

export function parseReportFormat(value: string | null, fallback: ReportFormat | null = null): ReportFormat | null {
  if (value === null || value === '') return fallback;
  return (REPORT_FORMATS as readonly string[]).includes(value) ? (value as ReportFormat) : null;
}

export type FilingOutcome = 'on-time' | 'late' | 'pending' | 'overdue';

/** Filed on or before the due date is on time; later is late. Not filed: overdue once the due date is past, else pending. */
export function classifyFiling(dueDate: string, filedOn: string | null, today: string): FilingOutcome {
  if (filedOn) return filedOn.slice(0, 10) <= dueDate.slice(0, 10) ? 'on-time' : 'late';
  return dueDate.slice(0, 10) < today ? 'overdue' : 'pending';
}

const OUTCOME_WORD: Record<FilingOutcome, string> = { 'on-time': 'Filed', late: 'Filed late', pending: 'Pending', overdue: 'Overdue' };

const byDue = (a: ReportRow, b: ReportRow) => a.dueDate.localeCompare(b.dueDate) || a.client.localeCompare(b.client) || a.filing.localeCompare(b.filing);

/** The ten columns of the raw CSV, as the page has always written them. */
export function filingReportCsv(rows: readonly ReportRow[]): string {
  return toCsv(
    ['Due', 'Client', 'Area', 'Filing', 'Period', 'Frequency', 'Filed on', 'Reference', 'Status', 'Proof files'],
    [...rows].sort(byDue).map((r) => [r.dueDate, r.client, r.area, r.filing, r.period, r.frequency, r.filedOn, r.reference, r.status, r.proofFiles]),
  );
}

export const filingReportFileName = (fileKey: string, format: ReportFormat): string => `filings-${fileKey}.${format}`;

export type FilingReport = {
  meta: DocMeta;
  kpis: KpiData[];
  columns: DocColumn[];
  sections: Array<ListSection & { rows: DocCells[] }>;
  notes: string[];
  /** Flat rows for the Excel "Filings" sheet. */
  sheetColumns: DocColumn[];
  sheetRows: DocCells[];
  counts: Record<'total' | FilingOutcome, number>;
};

const COLUMNS: DocColumn[] = [
  { key: 'dueDate', label: 'Due', width: 1.1, kind: 'date' },
  { key: 'client', label: 'Client', width: 2.4 },
  { key: 'filing', label: 'Filing', width: 2 },
  { key: 'period', label: 'Period', width: 1.2 },
  { key: 'frequency', label: 'Frequency', width: 1.1 },
  { key: 'filedOn', label: 'Filed on', width: 1.1, kind: 'date' },
  { key: 'reference', label: 'Reference (ARN)', width: 1.9 },
  { key: 'outcome', label: 'Status', width: 1.1, kind: 'status' },
  { key: 'proofFiles', label: 'Proof files', width: 0.8, kind: 'number' },
];

const cellsOf = (r: ReportRow, today: string): DocCells => ({
  dueDate: r.dueDate,
  client: r.client,
  area: r.area,
  filing: r.filing,
  period: r.period,
  frequency: r.frequency,
  filedOn: r.filedOn,
  reference: r.reference,
  outcome: OUTCOME_WORD[classifyFiling(r.dueDate, r.filedOn, today)],
  proofFiles: r.proofFiles,
});

const clientLine = (rows: readonly ReportRow[]): string => {
  const names = new Set(rows.map((r) => r.client).filter(Boolean));
  if (names.size === 1) return [...names][0]!;
  return names.size === 0 ? 'All clients' : `${names.size} clients`;
};

/** Everything the three formats need, computed once from the rows. */
export function buildFilingReport(rows: readonly ReportRow[], options: ReportOptions, today: string): FilingReport {
  const sorted = [...rows].sort(byDue);
  const counts = { total: sorted.length, 'on-time': 0, late: 0, pending: 0, overdue: 0 };
  for (const r of sorted) counts[classifyFiling(r.dueDate, r.filedOn, today)] += 1;
  const areas = [...new Set(sorted.map((r) => r.area || 'Other'))].sort((a, b) => a.localeCompare(b));
  const filters = options.filters?.filter(Boolean) ?? [];
  const kpis: KpiData[] = [
    { label: 'Total filings', value: String(counts.total), icon: 'F' },
    { label: 'Filed on time', value: String(counts['on-time']), icon: 'T', tone: 'positive' },
    { label: 'Filed late', value: String(counts.late), icon: 'L', tone: 'warning' },
    { label: 'Pending', value: String(counts.pending), icon: 'P' },
    { label: 'Overdue', value: String(counts.overdue), icon: 'O', tone: 'danger', negative: counts.overdue > 0 },
  ];
  const withoutClient = new Set(sorted.map((r) => r.client)).size <= 1;
  const columns = withoutClient ? COLUMNS.filter((c) => c.key !== 'client') : COLUMNS;
  return {
    meta: {
      title: 'Filing Status Report',
      client: clientLine(sorted),
      period: { label: options.fyLabel ?? 'All periods', lines: [filters.length ? `Filters: ${filters.length} applied` : 'No filters', `Prepared on ${date(today)}`] },
    },
    kpis,
    columns,
    sections: areas.map((area) => {
      const own = sorted.filter((r) => (r.area || 'Other') === area).map((r) => cellsOf(r, today));
      return { title: area, note: `${own.length} ${own.length === 1 ? 'filing' : 'filings'}`, columns, rows: own, emptyText: 'No filings' };
    }),
    notes: [
      `Filed on time: filed on or before the due date. Filed late: filed after it. Overdue: not filed and the due date has passed. Pending: not filed yet, due date not passed (as on ${date(today)}).`,
      filters.length ? `Filters applied: ${filters.join(' · ')}.` : 'No filters applied: every filing in view is listed.',
    ],
    sheetColumns: [COLUMNS[0]!, { key: 'area', label: 'Area', width: 1 }, ...COLUMNS.slice(1)],
    sheetRows: sorted.map((r) => cellsOf(r, today)),
    counts,
  };
}
