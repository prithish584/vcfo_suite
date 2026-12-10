/** Writes sample list Excel files (calendar list, calendar template) to look at. Run: npx tsx scripts/lists-samples.ts <out-dir> */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { STATUTORY_DEADLINES } from '../src/data/statutory-calendar-fy2627';
import { tablesWorkbook } from '../src/lib/exports/table-xlsx';
import { buildStatutoryCalendarWorkbook } from '../src/lib/statutory-calendar/template';

async function main(): Promise<void> {
  const out = process.argv[2];
  if (!out) throw new Error('Usage: npx tsx scripts/lists-samples.ts <out-dir>');
  mkdirSync(out, { recursive: true });
  const client = 'Ember Technologies Private Limited';
  const calendar = await tablesWorkbook(
    [
      {
        sheet: 'Compliance calendar',
        columns: ['Due date', 'Filing', 'Client', 'Period', 'Law', 'Status'],
        kinds: ['date', 'text', 'text', 'text', 'text', 'status'],
        rows: [
          ['2026-11-20', 'GSTR-3B', client, 'Oct 2026', 'GST', 'Overdue'],
          ['2026-11-30', 'TDS return Q2', client, 'Q2 FY 2026-27', 'Income tax', 'Filed'],
          ['2026-12-11', 'GSTR-1', client, 'Nov 2026', 'GST', 'Due soon'],
          ['2026-12-31', 'Form MGT-7', client, 'FY 2025-26', 'MCA', 'Upcoming'],
        ],
      },
    ],
    { title: 'Compliance calendar', client },
  );
  writeFileSync(path.join(out, 'calendar.xlsx'), calendar);
  writeFileSync(path.join(out, 'template.xlsx'), await buildStatutoryCalendarWorkbook(STATUTORY_DEADLINES.slice(0, 12)));
}
void main();
