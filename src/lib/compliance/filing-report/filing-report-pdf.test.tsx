// @vitest-environment node
import { createElement } from 'react';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderDocPdf } from '@/lib/doc-kit/pdf';
import type { ReportRow } from './filing-report';
import { FilingStatusDoc, halves } from './filing-report-pdf';

const TODAY = '2026-12-11';
const row = (o: Partial<ReportRow>): ReportRow => ({
  dueDate: '2026-11-20', client: 'Aravalli Foods Pvt Ltd', area: 'GST', filing: 'GSTR-3B', period: 'Oct 2026', frequency: 'monthly',
  filedOn: null, reference: null, status: 'Not started', proofFiles: 0, ...o,
});
const rows = [
  row({ period: 'Sep 2026', dueDate: '2026-10-20', filedOn: '2026-10-19' }),
  row({}),
  row({ client: 'Bluepeak Logistics LLP' }),
  row({ filing: 'TDS return 24Q', frequency: 'quarterly', period: 'Jul–Sep 2026', dueDate: '2026-10-31', filedOn: '2026-10-30' }),
  row({ filing: 'AOC-4', area: 'MCA', frequency: 'annual', period: 'FY 2025-26', dueDate: '2026-10-29', filedOn: '2026-10-27' }),
];

/** The PDF's text, through pdftotext when the machine has it (CI images may not). */
function pdfText(bytes: Buffer): string | null {
  if (spawnSync('pdftotext', ['-v']).error) return null;
  const dir = mkdtempSync(path.join(tmpdir(), 'filings-pdf-'));
  try {
    const file = path.join(dir, 'r.pdf');
    writeFileSync(file, bytes);
    return execFileSync('pdftotext', ['-layout', file, '-']).toString();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('FilingStatusDoc', () => {
  it('renders page 1 as the dashboard, then the Monthly, Quarterly and Annual pages, with the filters', async () => {
    const bytes = await renderDocPdf(createElement(FilingStatusDoc, { rows, options: { fyLabel: 'FY 2026-27', filters: ['Status: Overdue'] }, today: TODAY }));
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    const text = pdfText(bytes);
    if (text === null) return;
    for (const words of ['Filing Status Report', 'Due this month', 'On time', 'Monthly Compliances', 'Quarterly Compliances', 'Annual Compliances', 'Needs attention', 'TDS return 24Q', 'AOC-4', 'How to read this report', 'Status: Overdue'])
      expect(text).toContain(words);
  });
});

describe('FilingStatusDoc with From / To ranges', () => {
  it('names the range in the banners and lists only the periods asked', async () => {
    const sep = String(2026 * 12 + 8);
    const options = { fyLabel: 'FY 2026-27', ranges: { monthly: { from: sep, to: sep } } };
    const bytes = await renderDocPdf(createElement(FilingStatusDoc, { rows, options, today: TODAY }));
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    const text = pdfText(bytes);
    if (text === null) return;
    expect(text).toContain('Monthly Compliances · Sep 2026');
    expect(text).toContain('1 filing in Sep 2026');
    // The Oct 2026 period is outside the range, so its group line is not on the Monthly page.
    expect(text).not.toMatch(/Oct 2026\s+\d+ filed · \d+ open/);
  });
});

describe('halves', () => {
  const group = (key: string, n: number) => ({ key, label: key, rows: Array.from({ length: n }, () => ({}) as never) });

  it('cuts the period groups where half the lines are reached, so the two tables are near the same height', () => {
    const [left, right] = halves([group('Apr', 3), group('May', 3), group('Jun', 3), group('Jul', 3)]);
    expect(left.map((g) => g.key)).toEqual(['Apr', 'May']);
    expect(right.map((g) => g.key)).toEqual(['Jun', 'Jul']);
  });

  it('keeps an empty list empty', () => {
    expect(halves([])).toEqual([[], []]);
  });
});
