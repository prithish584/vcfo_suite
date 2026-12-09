/**
 * Dry run of the onboarding tracker import (plan M3). It reads a client's compliance tracker
 * workbook, resolves every row with the default aliases and the track-from floor, and prints a
 * table per sheet with the totals. It touches no database and sends nothing.
 *
 *   npm run onboarding:dry-run -- --file <tracker.xlsx> --from 2026-04
 *
 * Options:
 *   --file <path>    the workbook (required). Keep client workbooks outside the repository.
 *   --from <month>   the track-from month, "2026-04" (required).
 *   --today <date>   the date filed dates are checked against; today in India by default.
 *   --rows           also print every row inside the window, with its key and message.
 *   --json           print the whole result as JSON instead of tables.
 */
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

import { parseTrackerWorkbook } from '../src/lib/onboarding/tracker/parse';
import { resolveTrackerRows } from '../src/lib/onboarding/tracker/resolve';
import type { ImportRowOutcome } from '../src/lib/onboarding/tracker/types';

const OUTCOMES: ImportRowOutcome[] = ['matched', 'duplicate', 'conflict', 'invalid_date', 'unmapped', 'ignored', 'before_start', 'error'];
const SHORT: Record<string, string> = {
  matched: 'matched',
  duplicate: 'dup',
  conflict: 'conflict',
  invalid_date: 'bad date',
  unmapped: 'unmapped',
  ignored: 'ignored',
  before_start: 'before',
  error: 'error',
};

function argValue(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

function table(headers: string[], rows: (string | number)[][]): string {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i] ?? '').length)));
  const line = (cells: (string | number)[]) => cells.map((c, i) => String(c ?? '').padEnd(widths[i]!)).join('  ').trimEnd();
  return [line(headers), line(widths.map((w) => '-'.repeat(w))), ...rows.map(line)].join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  const file = argValue(args, '--file');
  const from = argValue(args, '--from');
  if (!file || !from) {
    console.error('Usage: npm run onboarding:dry-run -- --file <tracker.xlsx> --from 2026-04 [--today 2026-12-09] [--rows] [--json]');
    process.exit(2);
  }
  const parsed = await parseTrackerWorkbook(readFileSync(file));
  const resolved = resolveTrackerRows(parsed, { trackFrom: from, today: argValue(args, '--today') });

  if (args.includes('--json')) {
    console.log(JSON.stringify({ sheets: parsed.sheets, errors: parsed.errors, warnings: parsed.warnings, ...resolved }, null, 2));
    return;
  }

  console.log(`Tracker dry run: ${basename(file)}, tracking from ${resolved.summary.trackFrom}. No database is touched.\n`);
  for (const e of parsed.errors) console.log(`ERROR: ${e.message}`);

  const { summary } = resolved;
  console.log(
    table(
      ['#', 'sheet', 'period', 'status', 'rows', 'filed dates', ...OUTCOMES.map((o) => SHORT[o]!)],
      summary.sheets.map((s, i) => [
        i + 1,
        s.sheet.trim(),
        s.period ?? '-',
        s.status,
        s.rows,
        s.withFiledDate,
        ...OUTCOMES.map((o) => s.counts[o] ?? 0),
      ]),
    ),
  );
  const totals = summary.totals;
  console.log(
    `\nTotals: ${totals.rows} rows; ${totals.withFiledDate} filed dates to set; ` +
      OUTCOMES.map((o) => `${SHORT[o]} ${totals[o] ?? 0}`).join(', ') +
      '.',
  );
  const activityRows = resolved.rows.filter((r) => r.outcome === 'matched' && r.activityKey);
  if (activityRows.length) {
    console.log(`Activity rows (not statutory filings): ${activityRows.length}, of which ${activityRows.filter((r) => r.filedOn).length} have a date.`);
  }
  const inWindow = summary.sheets.filter((s) => s.status === 'read' && s.period && s.period >= summary.trackFrom);
  const skipped = summary.sheets.filter((s) => s.status !== 'read' && s.status !== 'empty');
  console.log(`Sheets in the window: ${inWindow.length} (${inWindow.map((s) => s.sheet.trim()).join(', ')}).`);
  if (skipped.length) console.log(`Sheets skipped: ${skipped.map((s) => `${s.sheet.trim()} (${s.status})`).join(', ')}.`);

  if (summary.unmapped.length) {
    console.log('\nRows that need an alias (act | form):');
    for (const u of summary.unmapped) console.log(`  ${u.rows} x  ${u.act} | ${u.form || '-'}`);
  }
  const inWindowIssues = resolved.rows.filter((r) => ['conflict', 'invalid_date', 'error'].includes(r.outcome));
  if (inWindowIssues.length) {
    console.log('\nRows to look at:');
    for (const r of inWindowIssues) console.log(`  ${r.sheet.trim()} row ${r.rowNumber} [${r.outcome}] ${r.act} | ${r.form}: ${r.message}`);
  }
  const fileWarnings = parsed.warnings.filter((w) => !w.sheet || inWindow.some((s) => s.sheet === w.sheet));
  if (fileWarnings.length) {
    console.log(`\nWarnings in the window (${fileWarnings.length}):`);
    for (const w of fileWarnings) console.log(`  ${w.sheet?.trim() ?? 'file'}${w.row ? ` row ${w.row}` : ''}${w.column ? ` (${w.column})` : ''}: ${w.message}`);
  }

  if (args.includes('--rows')) {
    console.log('\nRows inside the window:');
    console.log(
      table(
        ['sheet', 'row', 'act', 'form', 'filed', 'outcome', 'key', 'message'],
        resolved.rows
          .filter((r) => r.outcome !== 'before_start')
          .map((r) => [r.sheet.trim(), r.rowNumber, r.act.slice(0, 32), r.form.slice(0, 28), r.filedOn ?? '', r.outcome, r.periodKey ?? '', r.message ?? '']),
      ),
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
