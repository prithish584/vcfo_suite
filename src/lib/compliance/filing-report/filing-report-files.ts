import { createElement } from 'react';
import { CSV_MIME } from '@/lib/doc-kit';
import { date } from '@/lib/doc-kit/format';
import { renderDocPdf } from '@/lib/doc-kit/pdf';
import { todayIST } from '@/lib/compliance/filings';
import { buildCadenceReport } from './cadence';
import { buildFilingReport, filingReportCsv, filingReportFileName, type ReportFormat, type ReportOptions, type ReportRow } from './filing-report';
import { FilingStatusDoc } from './filing-report-pdf';
import { filingStatusWorkbook } from './filing-report-xlsx';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const PDF_MIME = 'application/pdf';

export type ReportFile = { body: Buffer | string; contentType: string; fileName: string };

/** The file for one export: the PDF or Excel report, or the raw CSV. `fileKey` is the part after "filings-" in the name. */
export async function buildReportFile(format: ReportFormat, rows: readonly ReportRow[], options: ReportOptions, fileKey: string, now: Date = new Date()): Promise<ReportFile> {
  const fileName = filingReportFileName(fileKey, format);
  if (format === 'csv') return { body: filingReportCsv(rows), contentType: CSV_MIME, fileName };
  const today = todayIST(now);
  // Frequency first (owner, 11 Dec 2026): Monthly, Quarterly and Yearly, in the PDF and the Excel alike.
  if (format === 'pdf') return { body: await renderDocPdf(createElement(FilingStatusDoc, { rows, options, today })), contentType: PDF_MIME, fileName };
  const report = buildFilingReport(rows, options, today);
  const model = buildCadenceReport(rows, options.fyLabel, today);
  return { body: await filingStatusWorkbook({ rows, report, model, today, preparedOn: date(today) }), contentType: XLSX_MIME, fileName };
}

/** The download response for a built file. */
export function reportResponse(file: ReportFile): Response {
  const body = typeof file.body === 'string' ? file.body : new Uint8Array(file.body);
  return new Response(body, {
    headers: { 'content-type': file.contentType, 'content-disposition': `attachment; filename="${file.fileName}"`, 'cache-control': 'no-store' },
  });
}
