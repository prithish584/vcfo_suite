import ExcelJS from 'exceljs';
import { text, type WorkbookInput } from '@/lib/receivables/import-workbook';
import { isZip } from '@/lib/receivables/tally-sales-register';

/**
 * MIS — reads the hand-kept "Sevice Line Alloc" sheet (Employee ID | Employee Name | Department |
 * Revised Category) once, to start a book's employee master (docs/specs/mis/PLAN.md, section 8).
 * After that the master lives in the app and the sheet is no longer needed.
 *
 * "Revised Category" is the employee's fixed service line, sometimes with a sub-line after a dash:
 * "TA", "Workspace", "BSS - HR Ops", "BSS - IT and Admin", "Client management", "Management".
 */

export class AllocImportError extends Error {
  constructor(readonly code: 'not_xlsx' | 'no_alloc_sheet') {
    super(code);
  }
}

export type AllocRow = { code: string | null; name: string; department: string | null; category: string; sourceRow: number };

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

const tidy = (s: string) => s.trim().replace(/\s+/g, ' ');

/** "BSS -  HR Ops" → { line: "BSS", subLine: "HR Ops" }; "TA" → { line: "TA", subLine: null }. */
export function splitCategory(category: string): { line: string; subLine: string | null } {
  const c = tidy(category);
  const m = c.match(/^(.+?)\s+-\s+(.+)$/);
  return m ? { line: m[1], subLine: m[2] } : { line: c, subLine: null };
}

const HEAD = {
  code: ['employeeid', 'empid', 'employeecode'],
  name: ['employeename', 'employeesname', 'name'],
  department: ['department', 'dept'],
  category: ['revisedcategory', 'category'],
} as const;

/** A cell as text; an Excel error (#N/A from a VLOOKUP) reads as empty. */
function cellText(v: ExcelJS.CellValue): string {
  if (v && typeof v === 'object' && 'error' in v) return '';
  if (v && typeof v === 'object' && 'result' in v && v.result && typeof v.result === 'object' && 'error' in v.result) return '';
  return text(v);
}

export async function parseServiceLineAlloc(input: Uint8Array | ArrayBuffer): Promise<AllocRow[]> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!isZip(bytes)) throw new AllocImportError('not_xlsx');
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(Buffer.from(bytes) as unknown as WorkbookInput);
  } catch {
    throw new AllocImportError('not_xlsx');
  }

  for (const ws of wb.worksheets) {
    for (let r = 1; r <= Math.min(ws.rowCount, 20); r++) {
      const row = ws.getRow(r);
      const col: Partial<Record<keyof typeof HEAD, number>> = {};
      for (let c = 1; c <= Math.max(row.cellCount, 1); c++) {
        const t = norm(text(row.getCell(c).value));
        for (const [k, names] of Object.entries(HEAD) as Array<[keyof typeof HEAD, readonly string[]]>) {
          if (!col[k] && names.includes(t)) col[k] = c;
        }
      }
      // The master sheet has Department and Revised Category; the month sheets have neither.
      if (!col.name || !col.category || !col.department) continue;
      const out: AllocRow[] = [];
      for (let rr = r + 1; rr <= ws.rowCount; rr++) {
        const rw = ws.getRow(rr);
        const name = tidy(cellText(rw.getCell(col.name).value));
        const category = tidy(cellText(rw.getCell(col.category).value));
        if (!name || !category || /^#n\/?a$/i.test(category)) continue;
        const code = col.code ? tidy(cellText(rw.getCell(col.code).value)) || null : null;
        const department = col.department ? tidy(cellText(rw.getCell(col.department).value)) || null : null;
        out.push({ code, name, department, category, sourceRow: rr });
      }
      return out;
    }
  }
  throw new AllocImportError('no_alloc_sheet');
}
