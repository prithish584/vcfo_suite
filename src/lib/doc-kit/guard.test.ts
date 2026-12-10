// @vitest-environment node
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Document guard: every file under src/lib that draws a PDF (@react-pdf/renderer) or writes an
 * Excel file (exceljs) must use the SBC Document Kit (import from '@/lib/doc-kit'), or be on one
 * of the lists below. A new generator that does neither fails this test.
 */

/** Statutory and filing documents keep the layout the authority expects; they never use the kit. */
export const STATUTORY_ALLOWLIST = [
  'src/lib/labour-registers/',
  'src/lib/incorporation-docs/',
  'src/lib/board-resolution/',
  'src/lib/board-meetings/',
] as const;

/** Files that only READ a workbook or PDF (importers, parsers) or are test helpers. They make no document. */
export const READER_ALLOWLIST = [
  'src/lib/ask/data-router/read.ts',
  'src/lib/budget/import-linked.ts',
  'src/lib/mis/report/switch.ts',
  'src/lib/mis/sales/parse-client-revenue.ts',
  'src/lib/mis/sales/parse-cost-centre-pl.ts',
  'src/lib/mis/setup/import-legacy.ts',
  'src/lib/mis/tb/detect-zoho-tb.ts',
  'src/lib/mis/tb/parse-tally-tb.ts',
  'src/lib/mis/tb/parse-zoho-tb.ts',
  'src/lib/mis/timesheet/entomo-pair.ts',
  'src/lib/mis/timesheet/import-alloc.ts',
  'src/lib/mis/timesheet/parse-entomo.ts',
  'src/lib/mis/timesheet/parse-pay-register.ts',
  'src/lib/mis/timesheet/parse-timesheet-log.ts',
  'src/lib/onboarding/tracker/parse.ts',
  'src/lib/onboarding/tracker/test-workbook.ts',
  'src/lib/receivables/import-workbook.ts',
  'src/lib/receivables/tally-sales-register.ts',
  'src/lib/statutory-calendar/parse.ts',
] as const;

/**
 * TEMPORARY: generators that do not use the kit yet. Remove an entry in the same change that moves
 * the file onto the kit (this test fails if an entry is stale, so the list can only shrink).
 */
export const NOT_YET_MIGRATED = [
  'src/lib/ask/pdf-brief-document.tsx',
  'src/lib/ask/pdf-brief.ts',
  'src/lib/ask/pdf-status-brief-document.tsx',
  'src/lib/budget/pdf.tsx',
  'src/lib/budget/xlsx.ts',
  'src/lib/exports/table-xlsx.ts',
  'src/lib/mis/report/pdf.tsx',
  'src/lib/mis/report/workbook.ts',
  'src/lib/receivables/statement-xlsx.ts',
  'src/lib/receivables/xlsx.ts',
  'src/lib/reports/partner-report-document.tsx',
  'src/lib/reports/render-partner-report.ts',
  'src/lib/statutory-calendar/template.ts',
] as const;

const ROOT = process.cwd();
const GENERATOR_IMPORT = /(?:from|import\(|require\()\s*['"](?:@react-pdf\/renderer|exceljs)['"]/;
const KIT_IMPORT = /['"]@\/lib\/doc-kit(?:\/[^'"]*)?['"]/;

function sourceFiles(dir: string): string[] {
  return readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : sourceFiles(rel);
    return /\.(ts|tsx)$/.test(e.name) && !/\.(test|spec)\.tsx?$/.test(e.name) ? [rel] : [];
  });
}

const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8');
const files = sourceFiles('src/lib').filter((f) => !f.startsWith('src/lib/doc-kit/'));
const generators = files.filter((f) => GENERATOR_IMPORT.test(read(f)));
const isStatutory = (f: string) => STATUTORY_ALLOWLIST.some((p) => f.startsWith(p));
const listed = (f: string) => isStatutory(f) || (READER_ALLOWLIST as readonly string[]).includes(f) || (NOT_YET_MIGRATED as readonly string[]).includes(f);

describe('document guard', () => {
  it('finds the generators (the scan itself works)', () => {
    expect(generators.length).toBeGreaterThan(20);
  });

  it('lets no PDF or Excel generator skip the doc-kit unless it is listed', () => {
    const offenders = generators.filter((f) => !KIT_IMPORT.test(read(f)) && !listed(f));
    expect(offenders, `Use @/lib/doc-kit, or add the file to an allowlist in guard.test.ts:\n${offenders.join('\n')}`).toEqual([]);
  });

  it('keeps the not-yet-migrated list honest: files exist, still skip the kit, and are generators', () => {
    const stale = NOT_YET_MIGRATED.filter((f) => !existsSync(path.join(ROOT, f)) || KIT_IMPORT.test(read(f)) || !GENERATOR_IMPORT.test(read(f)));
    expect(stale, `Remove from NOT_YET_MIGRATED:\n${stale.join('\n')}`).toEqual([]);
  });

  it('keeps the reader list honest: every file exists and still imports a generator library', () => {
    const stale = READER_ALLOWLIST.filter((f) => !existsSync(path.join(ROOT, f)) || !GENERATOR_IMPORT.test(read(f)));
    expect(stale).toEqual([]);
  });
});
