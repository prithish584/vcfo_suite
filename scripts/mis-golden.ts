/**
 * MIS golden check (docs/specs/mis/PLAN.md, section 7). Runs VCFO's MIS engine on a client's real
 * workbook and compares every figure with the value the workbook itself shows. Client files stay
 * on the machine that runs this; nothing is written or uploaded.
 *
 *   npm run mis:golden -- path/to/<client>_MIS_<month>.xlsx
 *   npm run mis:golden -- --timesheet path/to/Cost-Centre_TimeSheet_Allocation.xlsx [--names]
 *
 * Trial balance mode reads the workbook's "2. Mapping" (set-up) and "1. Paste TB" (the trial
 * balance) through the same code the app uses, then checks the result against the cached values
 * in "Management Summary". Exit code 1 when any figure differs by a rupee or more.
 *
 * Timesheet mode reads every month sheet of the entomo export, matches the rows to the employee
 * master built from the "Sevice Line Alloc" sheet, splits salaries with the app's code, and
 * compares each employee's cost per hour and every client cost with the cells of the sheet's own
 * cost block. It prints counts only; --names also lists who could not be matched.
 */
import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import { ledgerKey } from '../src/lib/mis/model';
import { parseLegacyMisWorkbook } from '../src/lib/mis/setup/import-legacy';
import { computeStatement } from '../src/lib/mis/statement/compute';
import { buildChecks } from '../src/lib/mis/statement/checks';
import { parseTallyTrialBalance } from '../src/lib/mis/tb/parse-tally-tb';
import { parseServiceLineAlloc, splitCategory } from '../src/lib/mis/timesheet/import-alloc';
import { matchTimesheet, type MasterEmployee } from '../src/lib/mis/timesheet/match';
import { parseEntomoTimesheet } from '../src/lib/mis/timesheet/parse-entomo';
import { splitSalaries } from '../src/lib/mis/timesheet/split';

type Row = { label: string; vcfo: number | string; workbook: number | string | null };

function num(v: ExcelJS.CellValue): number | null {
  if (typeof v === 'number') return v;
  if (v && typeof v === 'object' && 'result' in v && typeof v.result === 'number') return v.result;
  // exceljs drops a formula's cached result when it is 0, leaving only the formula.
  if (v && typeof v === 'object' && 'formula' in v && !('result' in v && v.result !== undefined)) return 0;
  return null;
}

function cellText(v: ExcelJS.CellValue): string {
  if (v == null) return '';
  if (typeof v === 'object' && 'result' in v) return String(v.result ?? '');
  if (typeof v === 'object' && 'richText' in v) return v.richText.map((r) => r.text).join('');
  return String(v);
}

/** The workbook's "Management Summary" figures, found by their labels. */
async function workbookFigures(bytes: Uint8Array) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer);
  const ws = wb.getWorksheet('Management Summary');
  if (!ws) throw new Error('The workbook has no "Management Summary" sheet.');
  const out: Record<string, number | null> = {};
  const lines: Record<string, number[]> = {};
  let inLines = false;
  ws.eachRow((row, r) => {
    const a = cellText(row.getCell(1).value).trim();
    if (a === 'REVENUE') {
      const next = ws.getRow(r + 1);
      out.revenue = num(next.getCell(1).value);
      out.ebitda = num(next.getCell(3).value);
      out.cash = num(next.getCell(7).value);
    }
    if (a === 'Service Line') inLines = true;
    else if (inLines && a === 'TOTAL') inLines = false;
    else if (inLines && a && a !== 'Unallocated Corporate OH') {
      lines[a] = [2, 3, 4, 6].map((c) => num(row.getCell(c).value) ?? 0);
    }
    if (a === 'Unallocated Corporate OH') out.unallocated = num(row.getCell(5).value);
    if (a === 'Add: Other Income') out.otherIncome = num(row.getCell(2).value);
    if (a === 'Less: Depreciation') out.depreciation = num(row.getCell(2).value);
    if (a === 'Less: Interest') out.interest = num(row.getCell(2).value);
    if (a === 'Profit Before Tax') out.pbt = num(row.getCell(2).value);
    if (a === 'Less: Tax') out.tax = num(row.getCell(2).value);
    if (a === 'Profit After Tax') out.pat = num(row.getCell(2).value);
    if (a === 'Ledgers read from Tally TB') out.ledgers = num(row.getCell(4).value);
  });
  return { figures: out, lines };
}

async function trialBalanceMode(path: string): Promise<boolean> {
  const bytes = new Uint8Array(readFileSync(path));
  const setup = await parseLegacyMisWorkbook(bytes);
  const tb = await parseTallyTrialBalance(bytes);
  const serviceLines = setup.serviceLines.map((l) => ({ id: l.name, code: l.name, name: l.name, kind: l.kind, sort: l.sort }));
  const heads = setup.heads.map((h) => ({ id: h.name, name: h.name, type: h.type, serviceLineId: h.serviceLine, sort: h.sort }));
  const ledgerMap = Object.fromEntries(setup.ledgerMap.map((m) => [ledgerKey(m.ledger), m.head]));
  const ohAllocation = Object.fromEntries(setup.serviceLines.filter((l) => l.allocationPct).map((l) => [l.name, l.allocationPct as number]));
  const s = computeStatement({ lines: tb.lines, heads, serviceLines, ledgerMap, ohAllocation });
  const { checks } = buildChecks({
    tb: { ledgers: tb.lines.length, debit: tb.totals.debit, credit: tb.totals.credit },
    statement: s,
    serviceLines,
    ohAllocation,
    tallyNetProfit: setup.tallyNetProfit,
  });
  const { figures: w, lines } = await workbookFigures(bytes);

  const rows: Row[] = [
    { label: 'Ledgers read', vcfo: tb.lines.length, workbook: w.ledgers },
    { label: 'Ledgers not mapped', vcfo: s.unmapped.length, workbook: 0 },
    { label: 'Revenue', vcfo: s.revenue, workbook: w.revenue },
    { label: 'EBITDA', vcfo: s.ebitda, workbook: w.ebitda },
    { label: 'Unallocated corporate OH', vcfo: s.unallocatedOverheads, workbook: w.unallocated },
    { label: 'Other income', vcfo: s.otherIncome, workbook: w.otherIncome },
    { label: 'Depreciation', vcfo: s.depreciation, workbook: w.depreciation },
    { label: 'Interest', vcfo: s.interest, workbook: w.interest },
    { label: 'PBT', vcfo: s.pbt, workbook: w.pbt },
    { label: 'Tax', vcfo: s.tax, workbook: w.tax },
    { label: 'PAT', vcfo: s.pat, workbook: w.pat },
    { label: 'Closing cash & bank', vcfo: s.cashClosing, workbook: w.cash },
  ];
  for (const l of s.lines) {
    const wl = lines[l.name];
    rows.push({ label: `${l.name} revenue`, vcfo: l.revenue, workbook: wl?.[0] ?? null });
    rows.push({ label: `${l.name} direct costs`, vcfo: l.direct, workbook: wl?.[1] ?? null });
    rows.push({ label: `${l.name} direct OH`, vcfo: l.directOverheads, workbook: wl?.[2] ?? null });
    rows.push({ label: `${l.name} EBITDA`, vcfo: l.ebitda, workbook: wl?.[3] ?? null });
  }

  console.log(`\n${setup.company ?? 'Workbook'} · ${tb.periodText ?? 'no period'} · sheet "${tb.sheetName}"\n`);
  let ok = true;
  for (const r of rows) {
    const match = typeof r.vcfo === 'number' && typeof r.workbook === 'number' ? Math.abs(r.vcfo - r.workbook) < 1 : r.vcfo === r.workbook;
    if (!match) ok = false;
    const f = (v: number | string | null) => (typeof v === 'number' ? v.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : String(v));
    console.log(`${match ? 'match   ' : 'DIFFERS '} ${r.label.padEnd(34)} ${f(r.vcfo).padStart(18)}  workbook ${f(r.workbook).padStart(18)}`);
  }
  console.log('\nChecks:');
  for (const c of checks) console.log(`  [${c.status}] ${c.label}${c.detail ? `: ${c.detail}` : ''}`);
  console.log(ok ? '\nAll figures match the workbook.\n' : '\nSome figures differ from the workbook.\n');
  return ok;
}

/** The sheet's own cost block: for each data row, client name → the cost cell, plus Cost Per Hour. */
async function sheetCostBlock(bytes: Uint8Array, sheetName: string) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer);
  const ws = wb.getWorksheet(sheetName)!;
  const header = ws.getRow(1);
  const width = Math.max(header.cellCount, ws.columnCount);
  let cphCol = 0;
  const seen = new Map<string, number>();
  const costCol = new Map<string, number>();
  for (let c = 1; c <= width; c++) {
    const t = cellText(header.getCell(c).value).trim();
    if (/^cost per hour$/i.test(t)) cphCol = c;
    if (!t) continue;
    if (seen.has(t)) costCol.set(t, c);
    else seen.set(t, c);
  }
  const rows = new Map<number, { cph: number | null; cost: Record<string, number> }>();
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const cost: Record<string, number> = {};
    for (const [name, c] of costCol) cost[name] = num(row.getCell(c).value) ?? 0;
    rows.set(r, { cph: cphCol ? num(row.getCell(cphCol).value) : null, cost });
  }
  return { rows, hasCostBlock: costCol.size > 0 };
}

async function timesheetMode(path: string, showNames: boolean): Promise<boolean> {
  const bytes = new Uint8Array(readFileSync(path));
  const alloc = await parseServiceLineAlloc(bytes);
  const master: MasterEmployee[] = alloc.map((a, i) => ({ id: `e${i}`, code: a.code, name: a.name, aliases: [] }));
  const lineOf = new Map(alloc.map((a, i) => [`e${i}`, splitCategory(a.category).line]));
  const first = await parseEntomoTimesheet(bytes);
  console.log(`\nEmployee master from "Sevice Line Alloc": ${master.length} people\n`);
  let ok = true;
  for (const sheet of first.sheets) {
    const t = await parseEntomoTimesheet(bytes, { sheet: sheet.name });
    const m = matchTimesheet(t.rows, master, t.columns, []);
    const splits = splitSalaries(t.rows, (r) => {
      const id = m.matched.get(r.sourceRow);
      return id ? { id, name: '', serviceLineId: lineOf.get(id) ?? null } : null;
    });
    const block = await sheetCostBlock(bytes, sheet.name);
    let cells = 0;
    let differ = 0;
    let cphDiffer = 0;
    t.rows.forEach((r, i) => {
      const want = block.rows.get(r.sourceRow);
      if (!want) return;
      const got = splits[i];
      if (want.cph != null && got.costPerHour != null && Math.abs(want.cph - got.costPerHour) > 0.001) cphDiffer++;
      for (const [col, v] of Object.entries(want.cost)) {
        cells++;
        if (Math.abs((got.cost[col] ?? 0) - v) >= 0.01) differ++;
      }
    });
    const gross = splits.reduce((s, x) => s + x.gross, 0);
    const unalloc = splits.reduce((s, x) => s + x.unallocated, 0);
    const flagged = splits.filter((x) => x.flags.some((f) => f !== 'unmatched')).length;
    const sheetOk = differ === 0 && cphDiffer === 0;
    if (!sheetOk) ok = false;
    console.log(
      `${sheetOk ? 'match   ' : 'DIFFERS '} ${sheet.name.padEnd(8)} rows ${String(t.rows.length).padStart(3)} · matched ${String(m.matched.size).padStart(3)} · new ${m.unmatched.length + m.ambiguous.length} · ` +
        `cost cells ${cells} (${differ} differ) · cost/hr differ ${cphDiffer} · gross ${gross.toLocaleString('en-IN', { maximumFractionDigits: 0 })} · unallocated ${unalloc.toLocaleString('en-IN', { maximumFractionDigits: 0 })} · flagged ${flagged}`,
    );
    if (showNames && (m.unmatched.length || m.ambiguous.length)) {
      console.log(`           not matched: ${[...m.unmatched, ...m.ambiguous].map((r) => r.rawName).join(', ')}`);
    }
  }
  console.log(ok ? '\nEvery cost cell matches the sheet.\n' : '\nSome cost cells differ from the sheet.\n');
  return ok;
}

async function main() {
  const args = process.argv.slice(2);
  const path = args.find((a) => !a.startsWith('--'));
  if (!path) {
    console.error('Usage: npm run mis:golden -- [--timesheet [--names]] <file.xlsx>');
    process.exit(2);
  }
  const ok = args.includes('--timesheet') ? await timesheetMode(path, args.includes('--names')) : await trialBalanceMode(path);
  process.exit(ok ? 0 : 1);
}

void main();
