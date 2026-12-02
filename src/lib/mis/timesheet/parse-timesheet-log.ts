import type ExcelJS from 'exceljs';
import { cellDate, cellNumber, cellText, headingsOf } from './parse-pay-register';

/**
 * MIS — reads the entomo "Timesheet Comprehensive" export: one row per timesheet entry (a person, a
 * day, a project, decimal hours). Between people the export puts a row that holds only the person's
 * name; such rows have neither a date nor hours and are skipped. Pure: an opened workbook in, entries out.
 */

export type LogEntry = {
  rawCode: string | null;
  rawName: string;
  /** YYYY-MM-DD, or null when the Activity Date could not be read. */
  date: string | null;
  hours: number;
  client: string;
  draft: boolean;
};

export const NO_CLIENT = 'No client';

/** The Activity Date: text in dd/mm/yyyy (the export's form), text in yyyy-mm-dd, or a real date cell. */
function activityDate(v: ExcelJS.CellValue): string | null {
  const real = cellDate(v);
  if (real) return real;
  const s = cellText(v);
  const dmy = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/);
  if (dmy) {
    const [d, m] = [Number(dmy[1]), Number(dmy[2])];
    if (d < 1 || d > 31 || m < 1 || m > 12) return null;
    return `${dmy[3]}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : null;
}

/** Reads every entry of the first tab that has the log's headings, or returns null when no tab has them. */
export function readTimesheetLog(wb: ExcelJS.Workbook): LogEntry[] | null {
  for (const ws of wb.worksheets) {
    for (let r = 1; r <= Math.min(ws.rowCount, 10); r++) {
      const h = headingsOf(ws.getRow(r));
      const name = h.get('employeename');
      const date = h.get('activitydate');
      const hours = h.get('totalhours');
      if (!name || !date || !hours) continue;
      const code = h.get('employeeid');
      const client = h.get('client');
      const project = h.get('projectname');
      const status = h.get('approvalstatus');

      const entries: LogEntry[] = [];
      for (let i = r + 1; i <= ws.rowCount; i++) {
        const row = ws.getRow(i);
        const hrs = cellNumber(row.getCell(hours).value);
        const hasDate = cellText(row.getCell(date).value) !== '';
        if (hrs === null && !hasDate) continue; // a separator row, or a blank one
        entries.push({
          rawCode: (code && cellText(row.getCell(code).value)) || null,
          rawName: cellText(row.getCell(name).value),
          date: activityDate(row.getCell(date).value),
          hours: hrs ?? 0,
          client: (client && cellText(row.getCell(client).value)) || (project && cellText(row.getCell(project).value)) || NO_CLIENT,
          draft: status ? cellText(row.getCell(status).value).toLowerCase() === 'draft' : false,
        });
      }
      return entries;
    }
  }
  return null;
}
