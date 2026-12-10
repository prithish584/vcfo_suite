import { NextResponse } from 'next/server';
import type { SnapshotRow } from './model';
import { receivablesPdf } from './pdf';
import { statementFileName, type Statement } from './statement';
import { statementPdf } from './statement-pdf';
import { statementWorkbook } from './statement-xlsx';
import { receivablesWorkbook, receivablesWorkbookName } from './xlsx';

/**
 * Download responses shared by the receivables export and statement routes: the same data as Excel
 * (the default) or as PDF (`?format=pdf`). An unknown `format` is a 400, never a silent fallback.
 */

export type DownloadFormat = 'xlsx' | 'pdf';

const TYPES: Record<DownloadFormat, string> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
};

/** Reads `format`: missing means Excel; anything but xlsx or pdf is `null` (the caller answers 400). */
export function parseDownloadFormat(raw: string | null): DownloadFormat | null {
  if (raw === null || raw === '' || raw === 'xlsx') return 'xlsx';
  return raw === 'pdf' ? 'pdf' : null;
}

export const badFormat = (): NextResponse => NextResponse.json({ error: 'format' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });

function fileResponse(bytes: Uint8Array, format: DownloadFormat, name: string, extra: Record<string, string> = {}): NextResponse {
  return new NextResponse(Buffer.from(bytes), {
    headers: { 'Content-Type': TYPES[format], 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store', ...extra },
  });
}

/** The receivables sheet as Excel or PDF, named `Receivables[-<view>]_<Client>_<DD-MM-YYYY>.<ext>`. */
export async function receivablesDownload(
  format: DownloadFormat,
  input: { rows: SnapshotRow[]; today: string; clientOrgName: string; view?: string },
  extraHeaders: Record<string, string> = {},
): Promise<NextResponse> {
  const { rows, today, clientOrgName, view } = input;
  const client = [clientOrgName, view].filter(Boolean).join(' · ');
  const bytes = format === 'pdf' ? await receivablesPdf(rows, today, { client }) : await receivablesWorkbook(rows, today, { client });
  const xlsxName = receivablesWorkbookName(clientOrgName, today, view);
  return fileResponse(bytes, format, format === 'pdf' ? xlsxName.replace(/\.xlsx$/, '.pdf') : xlsxName, extraHeaders);
}

/** A statement of account as Excel or PDF. */
export async function statementDownload(format: DownloadFormat, statement: Statement, clientOrgName: string): Promise<NextResponse> {
  const bytes = format === 'pdf' ? await statementPdf(statement, clientOrgName) : await statementWorkbook(statement, clientOrgName);
  return fileResponse(bytes, format, statementFileName(statement.client ?? clientOrgName, statement.from, statement.to, new Date(), format));
}
