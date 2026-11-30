import ExcelJS from 'exceljs';
import { text, type WorkbookInput } from '@/lib/receivables/import-workbook';
import { amountOf, isZip } from '@/lib/receivables/tally-sales-register';
import { HEAD_TYPE_LABEL, type HeadType, type ServiceLineKind } from '../model';

/**
 * MIS — reads the set-up out of a client's existing MIS workbook (docs/specs/mis/PLAN.md), so a
 * new book starts with the client's own service lines, report heads and ledger mapping instead of
 * a blank form. Pure: bytes in, set-up out; nothing is stored here.
 *
 * The workbook is the pilot client's MIS model ("<client>_MIS_<month>.xlsx"). Its sheet "2. Mapping" holds:
 *  - the settings block: "Company name", "Show amounts in", "Tally Net Profit for the month";
 *  - "CORPORATE OVERHEAD ALLOCATION %": a "Service Line | Allocation %" table ending in "Total".
 *    Those are the revenue lines;
 *  - "LEDGER MAPPING": "Tally Ledger Name | Report Head (pick)" rows, and beside them the list of
 *    report heads, "Report Head | Type | Service Line".
 * Headings are searched for, never assumed at fixed rows.
 *
 * Any service line that a report head names but the allocation table does not (the pilot's
 * "Corporate") is an overhead pool: its overheads are spread over the lines by the allocation %.
 */

export class LegacyImportError extends Error {
  constructor(readonly code: 'not_xlsx' | 'no_mapping_sheet') {
    super(code);
  }
}

export type LegacySetup = {
  company: string | null;
  amountsIn: 'rupees' | 'lakhs' | 'crores';
  tallyNetProfit: number | null;
  serviceLines: Array<{ name: string; kind: ServiceLineKind; sort: number; allocationPct: number | null }>;
  heads: Array<{ name: string; type: HeadType; serviceLine: string | null; sort: number }>;
  ledgerMap: Array<{ ledger: string; head: string }>;
  warnings: string[];
};

const TYPE_BY_LABEL: Record<string, HeadType> = Object.fromEntries(
  (Object.entries(HEAD_TYPE_LABEL) as Array<[HeadType, string]>).map(([k, v]) => [norm(v), k]),
);

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** "Direct Cost", "Cash & Bank", "Not in MIS" → the head type. */
export function headTypeOf(label: string): HeadType | null {
  return TYPE_BY_LABEL[norm(label)] ?? null;
}

type Pos = { r: number; c: number };

function findCell(ws: ExcelJS.Worksheet, test: (t: string) => boolean, maxRow = 80): Pos | null {
  for (let r = 1; r <= Math.min(ws.rowCount, maxRow); r++) {
    const row = ws.getRow(r);
    for (let c = 1; c <= Math.min(row.cellCount || 1, 12); c++) {
      if (test(norm(text(row.getCell(c).value)))) return { r, c };
    }
  }
  return null;
}

const cell = (ws: ExcelJS.Worksheet, r: number, c: number) => text(ws.getRow(r).getCell(c).value).trim();

export async function parseLegacyMisWorkbook(input: Uint8Array | ArrayBuffer): Promise<LegacySetup> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!isZip(bytes)) throw new LegacyImportError('not_xlsx');
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(Buffer.from(bytes) as unknown as WorkbookInput);
  } catch {
    throw new LegacyImportError('not_xlsx');
  }
  const ws =
    wb.worksheets.find((s) => /mapping/i.test(s.name) && findCell(s, (t) => t === 'tallyledgername', 400)) ??
    wb.worksheets.find((s) => findCell(s, (t) => t === 'tallyledgername', 400));
  if (!ws) throw new LegacyImportError('no_mapping_sheet');

  const warnings: string[] = [];

  // Settings block.
  const companyAt = findCell(ws, (t) => t === 'companyname');
  const company = companyAt ? cell(ws, companyAt.r, companyAt.c + 1) || null : null;
  const unitsAt = findCell(ws, (t) => t === 'showamountsin');
  const unitsText = unitsAt ? norm(cell(ws, unitsAt.r, unitsAt.c + 1)) : '';
  const amountsIn = unitsText === 'lakhs' ? 'lakhs' : unitsText === 'crores' ? 'crores' : 'rupees';
  const npAt = findCell(ws, (t) => t.startsWith('tallynetprofit'));
  const tallyNetProfit = npAt ? amountOf(ws.getRow(npAt.r).getCell(npAt.c + 1).value) : null;

  // Allocation table: the revenue lines and their corporate OH %.
  const lines: LegacySetup['serviceLines'] = [];
  const allocAt = findCell(ws, (t) => t === 'serviceline' , 60);
  if (allocAt && norm(cell(ws, allocAt.r, allocAt.c + 1)).startsWith('allocation')) {
    for (let r = allocAt.r + 1; r <= allocAt.r + 40; r++) {
      const name = cell(ws, r, allocAt.c);
      if (!name || norm(name) === 'total') break;
      const pct = amountOf(ws.getRow(r).getCell(allocAt.c + 1).value);
      lines.push({ name, kind: 'line', sort: lines.length, allocationPct: pct });
    }
  }

  // Ledger mapping block: the header row holds "Tally Ledger Name" and, to its right, "Report Head".
  const mapAt = findCell(ws, (t) => t === 'tallyledgername', 400)!;
  const headerRow = ws.getRow(mapAt.r);
  let headCol = 0;
  let pickCol = mapAt.c + 1;
  for (let c = mapAt.c + 1; c <= Math.min(headerRow.cellCount || 12, 16); c++) {
    const t = norm(text(headerRow.getCell(c).value));
    if (t.startsWith('reportheadpick')) pickCol = c;
    else if (t === 'reporthead' && !headCol) headCol = c;
  }

  const heads: LegacySetup['heads'] = [];
  if (headCol) {
    for (let r = mapAt.r + 1; r <= ws.rowCount; r++) {
      const name = cell(ws, r, headCol);
      if (!name) continue;
      const typeText = cell(ws, r, headCol + 1);
      const type = headTypeOf(typeText);
      if (!type) {
        warnings.push(`Report head "${name}" has an unknown type "${typeText}"; skipped.`);
        continue;
      }
      const line = cell(ws, r, headCol + 2) || null;
      heads.push({ name, type, serviceLine: type === 'cash' || type === 'not_in_mis' ? null : line, sort: heads.length });
    }
  }

  // Service lines named by heads but missing from the allocation table are overhead pools.
  const known = new Set(lines.map((l) => norm(l.name)));
  for (const h of heads) {
    if (h.serviceLine && !known.has(norm(h.serviceLine))) {
      known.add(norm(h.serviceLine));
      lines.push({ name: h.serviceLine, kind: 'overhead_pool', sort: lines.length, allocationPct: null });
    }
  }

  const headNames = new Set(heads.map((h) => norm(h.name)));
  const ledgerMap: LegacySetup['ledgerMap'] = [];
  const seen = new Set<string>();
  for (let r = mapAt.r + 1; r <= ws.rowCount; r++) {
    const ledger = cell(ws, r, mapAt.c).replace(/\s+/g, ' ');
    const head = cell(ws, r, pickCol);
    if (!ledger || !head) continue;
    const key = ledger.toLowerCase();
    if (seen.has(key)) {
      warnings.push(`Ledger "${ledger}" is mapped twice; the first row is kept.`);
      continue;
    }
    if (!headNames.has(norm(head))) {
      warnings.push(`Ledger "${ledger}" points at "${head}", which is not in the report head list; skipped.`);
      continue;
    }
    seen.add(key);
    ledgerMap.push({ ledger, head });
  }

  return { company, amountsIn, tallyNetProfit, serviceLines: lines, heads, ledgerMap, warnings };
}
