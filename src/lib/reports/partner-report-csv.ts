import type { PartnerReportData } from './partner-report';
import { toCsv } from '@/lib/doc-kit';
import { standardDownloadName } from '@/lib/files/download-name';

/**
 * The partner report as a CSV file that Excel opens (P-225). The app has no XLSX package, and
 * the rules forbid adding one, so the "Excel" format is a UTF-8 CSV with a byte-order mark
 * (Excel reads the BOM as UTF-8, so "–" and "·" survive; written by the document kit's `toCsv`). Same sections and numbers as the PDF
 * and the page (`buildPartnerReport`): a title block, the month's numbers, the managers and the
 * top risks, separated by blank lines. No money (R-37).
 */
export function partnerReportCsv(data: PartnerReportData, opts: { firmName: string; preparedOn: string }): string {
  // Sections are separated by blank lines, so the head row is the title and the rest follow as rows.
  const [head, ...rest]: Array<Array<string | number>> = [
    [`${opts.firmName} partner report`, data.monthLabel],
    ['Prepared on', opts.preparedOn],
    [data.clientLine],
    [],
    ['Number', 'Value'],
    ...data.numbers.map((n) => [n.k, n.v]),
    [],
    ['Manager', 'Clients', 'On time', 'Overdue', 'Days to COI'],
    ...data.managers.map((m) => [m.name, m.clients, m.onTime, m.overdue, m.daysToCoi]),
    [],
    ['Top risk', 'Client'],
    ...data.risks.map((r) => [r.title, r.companyName]),
  ];
  return toCsv(head as string[], rest);
}

/** GL-08: `Partner-Report-October-2026_SBC_<DD-MM-YYYY>.csv`; the firm stands in for the client. */
export function partnerReportCsvFilename(monthLabel: string, on: Date = new Date()): string {
  return standardDownloadName(`Partner Report ${monthLabel}`, 'SBC', 'csv', on);
}
