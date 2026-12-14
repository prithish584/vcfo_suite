import { z } from 'zod';
import { toCsv, type DocMeta, type KpiData } from '@/lib/doc-kit';
import { date } from '@/lib/doc-kit/format';
import type { DashOptions } from './filing-dashboard';

/**
 * Filing Status Report: the one description of a filings export, for the staff Filings page and the
 * client portal. The routes turn their rows into `ReportRow`s; this file validates them, writes the
 * CSV, and works out the header and the five counts. The frequency layout of the PDF and the Excel
 * (Monthly, Quarterly, Yearly) is in `cadence.ts`.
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

/** A panel's From / To range: two period keys (a month count, a quarter's last month, or an FY start year). */
const periodRangeSchema = z.object({ from: z.string().regex(/^\d{1,6}$/), to: z.string().regex(/^\d{1,6}$/) });
/** The dashboard's ranges, one optional range per frequency. */
export const dashRangesSchema = z
  .object({ monthly: periodRangeSchema.optional(), quarterly: periodRangeSchema.optional(), yearly: periodRangeSchema.optional() })
  .strict();

/** The body of the staff export route. `fileKey` names the file: filings-<fileKey>.<ext>. */
export const reportRequestSchema = z.object({
  rows: z.array(reportRowSchema).max(MAX_ROWS),
  filters: z.array(text(120)).max(MAX_FILTERS).default([]),
  fyLabel: text(40).optional(),
  fileKey: z.string().regex(/^[A-Za-z0-9_-]{1,60}$/),
  /** The From / To ranges set on the Dashboard; the PDF shows the same periods. */
  ranges: dashRangesSchema.optional(),
  /** Annual filings of earlier financial years, for an Annual range that spans years. */
  otherYears: z
    .array(z.object({ fyStart: z.number().int().min(2000).max(2100), rows: z.array(reportRowSchema).max(MAX_ROWS) }))
    .max(4)
    .default([]),
});

export type ReportRow = z.infer<typeof reportRowSchema>;
export type ReportOptions = { filters?: readonly string[]; fyLabel?: string } & DashOptions;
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
  counts: Record<'total' | FilingOutcome, number>;
};

const clientLine = (rows: readonly ReportRow[]): string => {
  const names = new Set(rows.map((r) => r.client).filter(Boolean));
  if (names.size === 1) return [...names][0]!;
  return names.size === 0 ? 'All clients' : `${names.size} clients`;
};

/** The header and the five counts, computed once from the rows. */
export function buildFilingReport(rows: readonly ReportRow[], options: ReportOptions, today: string): FilingReport {
  const sorted = [...rows].sort(byDue);
  const counts = { total: sorted.length, 'on-time': 0, late: 0, pending: 0, overdue: 0 };
  for (const r of sorted) counts[classifyFiling(r.dueDate, r.filedOn, today)] += 1;
  const filters = options.filters?.filter(Boolean) ?? [];
  const kpis: KpiData[] = [
    { label: 'Total filings', value: String(counts.total), icon: 'F' },
    { label: 'Filed on time', value: String(counts['on-time']), icon: 'T', tone: 'positive' },
    { label: 'Filed late', value: String(counts.late), icon: 'L', tone: 'warning' },
    { label: 'Pending', value: String(counts.pending), icon: 'P' },
    { label: 'Overdue', value: String(counts.overdue), icon: 'O', tone: 'danger', negative: counts.overdue > 0 },
  ];
  return {
    meta: {
      title: 'Filing Status Report',
      client: clientLine(sorted),
      period: { label: options.fyLabel ?? 'All periods', lines: [filters.length ? `Filters: ${filters.length} applied` : 'No filters', `Prepared on ${date(today)}`] },
    },
    kpis,
    counts,
  };
}
