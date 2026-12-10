import { createElement } from 'react';
import { CSV_MIME } from '@/lib/doc-kit';
import { date } from '@/lib/doc-kit/format';
import { ListDoc, renderDocPdf } from '@/lib/doc-kit/pdf';
import { buildListWorkbook } from '@/lib/doc-kit/xlsx';
import { todayIST } from '@/lib/compliance/filings';
import { buildFilingReport, filingReportCsv, filingReportFileName, type FilingReport, type ReportFormat, type ReportOptions, type ReportRow } from './filing-report';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const PDF_MIME = 'application/pdf';

export type ReportFile = { body: Buffer | string; contentType: string; fileName: string };

const pdfOf = (report: FilingReport): Promise<Buffer> =>
  renderDocPdf(createElement(ListDoc, { meta: report.meta, kpis: report.kpis, sections: report.sections, notes: report.notes, orientation: 'landscape' }));

const summaryRows = (report: FilingReport) => [
  { measure: 'Total filings', count: report.counts.total },
  { measure: 'Filed on time', count: report.counts['on-time'] },
  { measure: 'Filed late', count: report.counts.late },
  { measure: 'Pending', count: report.counts.pending },
  { measure: 'Overdue', count: report.counts.overdue },
];

/** One "Filings" sheet with every row, then a "Summary" sheet with the KPI counts. */
function xlsxOf(report: FilingReport, today: string): Promise<Buffer> {
  return buildListWorkbook({
    title: report.meta.title,
    client: report.meta.client,
    period: report.meta.period?.label,
    preparedOn: date(today),
    orientation: 'landscape',
    sheets: [
      { name: 'Filings', columns: report.sheetColumns, rows: report.sheetRows },
      { name: 'Summary', columns: [{ key: 'measure', label: 'Measure', width: 3 }, { key: 'count', label: 'Filings', kind: 'number' }], rows: summaryRows(report) },
    ],
  });
}

/** The file for one export: the PDF or Excel report, or the raw CSV. `fileKey` is the part after "filings-" in the name. */
export async function buildReportFile(format: ReportFormat, rows: readonly ReportRow[], options: ReportOptions, fileKey: string, now: Date = new Date()): Promise<ReportFile> {
  const fileName = filingReportFileName(fileKey, format);
  if (format === 'csv') return { body: filingReportCsv(rows), contentType: CSV_MIME, fileName };
  const today = todayIST(now);
  const report = buildFilingReport(rows, options, today);
  if (format === 'pdf') return { body: await pdfOf(report), contentType: PDF_MIME, fileName };
  return { body: await xlsxOf(report, today), contentType: XLSX_MIME, fileName };
}

/** The download response for a built file. */
export function reportResponse(file: ReportFile): Response {
  const body = typeof file.body === 'string' ? file.body : new Uint8Array(file.body);
  return new Response(body, {
    headers: { 'content-type': file.contentType, 'content-disposition': `attachment; filename="${file.fileName}"`, 'cache-control': 'no-store' },
  });
}
