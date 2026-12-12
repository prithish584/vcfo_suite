// @vitest-environment node
import { createElement } from 'react';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderDocPdf } from '@/lib/doc-kit/pdf';
import type { ReportRow } from './filing-report';
import { FilingStatusDoc } from './filing-report-pdf';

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
  it('renders a PDF with the frequency cards, the grids, the yearly list and the filters', async () => {
    const bytes = await renderDocPdf(createElement(FilingStatusDoc, { rows, options: { fyLabel: 'FY 2026-27', filters: ['Status: Overdue'] }, today: TODAY }));
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    const text = pdfText(bytes);
    if (text === null) return;
    for (const words of ['Filing Status Report', 'Monthly', 'Quarterly', 'Yearly', 'Needs attention', 'Monthly · FY 2026-27', 'Quarterly · FY 2026-27', 'AOC-4', 'Filed 30 Oct', 'Status: Overdue'])
      expect(text).toContain(words);
  });
});
