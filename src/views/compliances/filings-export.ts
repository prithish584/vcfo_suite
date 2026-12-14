import { areaLabel, filingWord } from '@/lib/compliance/spectrum-status';
import type { FilingRow } from '@/lib/compliance/filings';
import type { PortalFiling } from '@/lib/client-portal/compliances';
import type { ReportFormat, ReportRow } from '@/lib/compliance/filing-report/filing-report';
import type { DashRanges, YearRows } from '@/lib/compliance/filing-report/filing-dashboard';
import { standardNameFromFile } from '@/lib/files/download-name';
import { boardWord } from './filings-board';

/** Page rows as report rows: the area reads "Income tax", the status is the word the page shows. */
export function toReportRows(rows: readonly FilingRow[], now: Date, details?: Map<string, PortalFiling>): ReportRow[] {
  return rows.map((row) => {
    const detail = details?.get(row.id);
    return {
      dueDate: row.dueDate.slice(0, 10),
      client: row.companyName,
      area: areaLabel(row.compliance),
      filing: row.particular,
      period: row.periodLabel,
      frequency: row.frequency,
      filedOn: row.filedOn ? row.filedOn.slice(0, 10) : null,
      reference: detail?.acknowledgementNo?.trim() || null,
      status: details ? boardWord(row, detail, now) : filingWord(row, now),
      proofFiles: detail?.proofCount ?? 0,
    };
  });
}

export type ExportRequest = {
  format: ReportFormat;
  rows: ReportRow[];
  fileKey: string;
  filters: string[];
  fyLabel?: string;
  /** The dashboard panels' From / To ranges, so the PDF shows the same periods. */
  ranges?: DashRanges;
  /** Annual filings of earlier years, for an Annual range that spans years. */
  otherYears?: readonly YearRows[];
};

/** A file the export route made, ready to show or save. */
export type ExportFile = { blob: Blob; fileName: string };

/** Ask the export route for the file. Throws with a short message when the route refuses. */
export async function fetchFilingsExport({ format, rows, fileKey, filters, fyLabel, ranges, otherYears }: ExportRequest): Promise<ExportFile> {
  const res = await fetch(`/api/compliances/filings/export?format=${format}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ rows, fileKey, filters, fyLabel, ranges, otherYears: otherYears?.filter((y) => y.rows.length) ?? [] }),
  });
  if (!res.ok) throw new Error(res.status === 413 ? 'Too many rows to export at once' : 'The export failed');
  return { blob: await res.blob(), fileName: standardNameFromFile(`filings-${fileKey}.${format}`) };
}

/** Hand a file to the browser as a download. */
export function saveExportFile({ blob, fileName }: ExportFile): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Ask the export route for the file and hand it to the browser. Throws with a short message when the route refuses. */
export async function downloadFilingsExport(request: ExportRequest): Promise<void> {
  saveExportFile(await fetchFilingsExport(request));
}
