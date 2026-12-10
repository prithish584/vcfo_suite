import ExcelJS from 'exceljs';
import { COLOR, type DocColumn } from '@/lib/doc-kit';
import { addHeaderRow, XLSX_FONT } from '@/lib/doc-kit/xlsx';
import { computeBudget } from './engine';
import { BENEFIT_BASES, FREQUENCIES, MONTHS, ROW_SECTION, type BenefitData, type BudgetRow, type BudgetSection, type BudgetSettings, type BudgetState, type OnceData, type RecurringData, type RoleData, type RowKind } from './model';
import { taxActualsOf, type VarianceData } from './variance';
import { writeAdvanceTax, writeMaster, writeVariance, writeViews } from './xlsx-report';

/**
 * BUDGET EXCEL — the export of every tab and the import of the same layout. The fill-in sheets use
 * names (of lines, departments, months), never ids, so a person can type them, and importing an
 * exported file gives the same budget back.
 *
 * Month columns are headed Jan to Dec and written in financial-year order. Values go back by the
 * month name, so a file still imports after the financial-year start changes. The owner's own
 * workbook layout imports through `import-linked.ts`.
 */

const yes = (v: boolean) => (v ? 'Yes' : 'No');
const isYes = (v: unknown) => /^(y|yes|true|1)$/i.test(String(v ?? '').trim());
const monthName = (m: number | null | undefined) => (m ? MONTHS[m - 1] : '');
const monthNumber = (v: unknown) => {
  const at = MONTHS.findIndex((m) => m.toLowerCase() === String(v ?? '').trim().slice(0, 3).toLowerCase());
  return at < 0 ? 0 : at + 1;
};
const number = (v: unknown) => {
  const value = v && typeof v === 'object' && 'result' in (v as object) ? (v as { result: unknown }).result : v;
  const n = typeof value === 'number' ? value : parseFloat(String(value ?? '').replace(/[,₹\s]/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const text = (v: unknown) => {
  if (v == null) return '';
  if (typeof v === 'object' && 'richText' in (v as object)) return (v as { richText: { text: string }[] }).richText.map((t) => t.text).join('').trim();
  return String(v).trim();
};

/**
 * The head row of a sheet, in the kit's orange. On the fill-in sheets it is row 1 and its texts
 * are what the importer matches by name, so only the look is the kit's, never the cells.
 */
function header(ws: ExcelJS.Worksheet, values: string[]) {
  const columns: DocColumn[] = values.map((v, i) => ({ key: `c${i}`, label: v }));
  const row = addHeaderRow(ws, ws.rowCount + 1, columns);
  ws.autoFilter = undefined as unknown as ExcelJS.AutoFilter;
  ws.views = [{ state: 'frozen', ySplit: row.number, xSplit: 1, showGridLines: false }];
  return row;
}

/** A data row of a fill-in sheet: the values as they are (the importer reads them back), in the kit's font and hairline. */
function fillRow(ws: ExcelJS.Worksheet, values: ExcelJS.CellValue[]) {
  const row = ws.addRow(values);
  row.eachCell({ includeEmpty: true }, (c) => {
    c.font = { name: XLSX_FONT, size: 10, color: { argb: `FF${COLOR.ink.slice(1)}` } };
    c.border = { bottom: { style: 'thin', color: { argb: `FF${COLOR.line.slice(1)}` } } };
  });
  return row;
}

function fyMonthNames(settings: BudgetSettings): string[] {
  const start = settings.fyStartMonth - 1;
  return Array.from({ length: 12 }, (_, i) => MONTHS[(start + i) % 12]);
}

const refName = (list: { id: string; name: string }[], id: string) => list.find((x) => x.id === id)?.name ?? '';
const refId = (list: { id: string; name: string }[], name: unknown) => list.find((x) => x.name.toLowerCase() === text(name).toLowerCase())?.id ?? '';

interface Column<T> {
  head: string;
  get: (d: T, s: BudgetSettings) => ExcelJS.CellValue;
  set: (v: unknown, d: Partial<T>, s: BudgetSettings) => void;
}

const costColumns = <T extends RecurringData | OnceData>(): Column<T>[] => [
  { head: 'Cost item', get: (d) => d.name, set: (v, d) => ((d as unknown as RecurringData).name = text(v)) },
  { head: 'Master Budget line', get: (d, s) => refName(s.lines, d.lineId), set: (v, d, s) => ((d as unknown as RecurringData).lineId = refId(s.lines, v)) },
  { head: 'Currency', get: (d) => d.currency || 'INR', set: (v, d) => ((d as unknown as RecurringData).currency = text(v).toUpperCase() === 'INR' ? '' : text(v).toUpperCase()) },
  { head: 'GST %', get: (d) => d.gstPct, set: (v, d) => ((d as unknown as RecurringData).gstPct = number(v)) },
  { head: 'GST recoverable', get: (d) => yes(d.gstRecoverable), set: (v, d) => ((d as unknown as RecurringData).gstRecoverable = isYes(v)) },
  { head: 'Capital item', get: (d) => yes(d.capital), set: (v, d) => ((d as unknown as RecurringData).capital = isYes(v)) },
  { head: 'Life (years)', get: (d) => d.lifeYears, set: (v, d) => ((d as unknown as RecurringData).lifeYears = number(v) || 3) },
  { head: 'Payment lag (months)', get: (d) => d.payLagMonths, set: (v, d) => ((d as unknown as RecurringData).payLagMonths = number(v)) },
  { head: 'Department', get: (d, s) => refName(s.departments, d.departmentId), set: (v, d, s) => ((d as unknown as RecurringData).departmentId = refId(s.departments, v)) },
  { head: 'Location', get: (d, s) => refName(s.locations, d.locationId), set: (v, d, s) => ((d as unknown as RecurringData).locationId = refId(s.locations, v)) },
];

const noteColumn = <T extends { notes: string }>(): Column<T> => ({ head: 'Notes', get: (d) => d.notes, set: (v, d) => (d.notes = text(v)) });

const roleColumns: Column<RoleData>[] = [
  { head: 'Role', get: (d) => d.role, set: (v, d) => (d.role = text(v)) },
  { head: 'Department', get: (d, s) => refName(s.departments, d.departmentId), set: (v, d, s) => (d.departmentId = refId(s.departments, v)) },
  { head: 'Location', get: (d, s) => refName(s.locations, d.locationId), set: (v, d, s) => (d.locationId = refId(s.locations, v)) },
  { head: 'Annual CTC (INR)', get: (d) => d.ctc, set: (v, d) => (d.ctc = number(v)) },
  { head: 'Opening headcount', get: (d) => d.opening, set: (v, d) => (d.opening = number(v)) },
  { head: 'Joining day', get: (d) => d.joinDay, set: (v, d) => (d.joinDay = number(v) || 1) },
  { head: 'Increase %', get: (d) => d.incrementPct ?? '', set: (v, d) => (d.incrementPct = text(v) === '' ? null : number(v)) },
  { head: 'Increase month', get: (d) => monthName(d.incrementMonth), set: (v, d) => (d.incrementMonth = monthNumber(v) || null) },
  noteColumn<RoleData>(),
];

const benefitColumns: Column<BenefitData>[] = [
  { head: 'Benefit', get: (d) => d.name, set: (v, d) => (d.name = text(v)) },
  { head: 'Master Budget line', get: (d, s) => refName(s.lines, d.lineId), set: (v, d, s) => (d.lineId = refId(s.lines, v)) },
  {
    head: 'Cost basis',
    get: (d) => (d.basis ? BENEFIT_BASES[d.basis].label : ''),
    set: (v, d) => (d.basis = ((Object.keys(BENEFIT_BASES) as (keyof typeof BENEFIT_BASES)[]).find((k) => BENEFIT_BASES[k].label.toLowerCase() === text(v).toLowerCase()) ?? '') as BenefitData['basis']),
  },
  { head: 'Cost per unit', get: (d) => d.rate, set: (v, d) => (d.rate = number(v)) },
  { head: 'Applies to', get: (d, s) => (d.appliesTo === 'all' ? 'All' : refName(s.departments, d.appliesTo)), set: (v, d, s) => (d.appliesTo = refId(s.departments, v) || 'all') },
  { head: 'Exclude department', get: (d, s) => refName(s.departments, d.excludeDepartmentId), set: (v, d, s) => (d.excludeDepartmentId = refId(s.departments, v)) },
  { head: '% eligible', get: (d) => d.eligiblePct ?? '', set: (v, d) => (d.eligiblePct = text(v) === '' ? null : number(v)) },
  {
    head: 'When charged',
    get: (d) => (d.timing === 'monthly' ? 'Every month' : d.timing === 'quarter_end' ? 'Quarter-end months' : monthName(Number(d.timing))),
    set: (v, d) => {
      const t = text(v).toLowerCase();
      d.timing = t.startsWith('quarter') ? 'quarter_end' : monthNumber(v) ? String(monthNumber(v)) : 'monthly';
    },
  },
  { head: 'Location', get: (d, s) => refName(s.locations, d.locationId), set: (v, d, s) => (d.locationId = refId(s.locations, v)) },
  noteColumn<BenefitData>(),
];

const recurringColumns: Column<RecurringData>[] = [
  ...costColumns<RecurringData>(),
  { head: 'Amount (excl. GST)', get: (d) => d.amount, set: (v, d) => (d.amount = number(v)) },
  {
    head: 'Frequency',
    get: (d) => (d.frequency ? FREQUENCIES[d.frequency].label : ''),
    set: (v, d) => (d.frequency = ((Object.keys(FREQUENCIES) as (keyof typeof FREQUENCIES)[]).find((k) => FREQUENCIES[k].label.toLowerCase() === text(v).toLowerCase()) ?? '') as RecurringData['frequency']),
  },
  { head: 'Start month', get: (d) => monthName(d.startMonth), set: (v, d) => (d.startMonth = monthNumber(v)) },
  { head: 'End month', get: (d) => monthName(d.endMonth), set: (v, d) => (d.endMonth = monthNumber(v)) },
  { head: 'Escalation %', get: (d) => d.escalationPct, set: (v, d) => (d.escalationPct = number(v)) },
  { head: 'Escalation from', get: (d) => monthName(d.escalationMonth), set: (v, d) => (d.escalationMonth = monthNumber(v)) },
  noteColumn<RecurringData>(),
];

const onceColumns: Column<OnceData>[] = [...costColumns<OnceData>(), noteColumn<OnceData>()];

const SHEETS: { kind: RowKind; name: string; columns: Column<never>[]; monthFields: string[] }[] = [
  { kind: 'role', name: 'CTC & hiring', columns: roleColumns as Column<never>[], monthFields: ['hires', 'exits'] },
  { kind: 'benefit', name: 'Benefits', columns: benefitColumns as Column<never>[], monthFields: [] },
  { kind: 'admin_rec', name: 'Admin recurring', columns: recurringColumns as Column<never>[], monthFields: [] },
  { kind: 'admin_once', name: 'Admin one-off', columns: onceColumns as Column<never>[], monthFields: ['months'] },
  { kind: 'finance_rec', name: 'Finance recurring', columns: recurringColumns as Column<never>[], monthFields: [] },
  { kind: 'finance_once', name: 'Finance one-off', columns: onceColumns as Column<never>[], monthFields: ['months'] },
];

const MONTH_PREFIX: Record<string, string> = { hires: 'Joiners', exits: 'Exits', months: 'Amount' };

function writeFillSheets(wb: ExcelJS.Workbook, state: BudgetState, sections: BudgetSection[]) {
  const names = fyMonthNames(state.settings);
  for (const sheet of SHEETS) {
    if (!sections.includes(ROW_SECTION[sheet.kind])) continue;
    const ws = wb.addWorksheet(sheet.name);
    const heads = [...sheet.columns.map((c) => c.head), ...sheet.monthFields.flatMap((f) => names.map((m) => `${MONTH_PREFIX[f]} ${m}`))];
    header(ws, heads);
    ws.columns.forEach((c, i) => (c.width = i === 0 ? 30 : 14));
    for (const row of state.rows.filter((r) => r.kind === sheet.kind)) {
      const values: ExcelJS.CellValue[] = sheet.columns.map((c) => c.get(row.data as never, state.settings));
      for (const f of sheet.monthFields) {
        const series = (row.data as unknown as Record<string, number[]>)[f] ?? [];
        names.forEach((m) => values.push(series[MONTHS.indexOf(m as (typeof MONTHS)[number])] ?? 0));
      }
      fillRow(ws, values);
    }
  }
}

/** The whole budget this viewer may see. `sections` limits the fill-in sheets. */
export async function budgetWorkbook(state: BudgetState, options: { sections: BudgetSection[]; master: boolean; variance?: VarianceData | null }): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'VCFO Suite';
  if (options.master) {
    const result = computeBudget(state);
    writeMaster(wb, state, result);
    writeViews(wb, state, result);
    const actuals = options.variance ? taxActualsOf(state.settings, options.variance.months, options.variance.actuals) : null;
    writeAdvanceTax(wb, state, result, actuals?.approved.some(Boolean) ? actuals : null);
    if (options.variance) writeVariance(wb, state, result, options.variance);
  }
  writeFillSheets(wb, state, options.sections);
  return new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}

/** A blank workbook in the import layout, listing the names the budget accepts. */
export async function budgetTemplateWorkbook(settings: BudgetSettings, sections: BudgetSection[]): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'VCFO Suite';
  writeFillSheets(wb, { settings, rows: [] }, sections);
  const names = wb.addWorksheet('Accepted names');
  names.columns = [{ width: 36 }, { width: 30 }, { width: 30 }, { width: 30 }, { width: 30 }];
  header(names, ['Master Budget line', 'Department', 'Location', 'Cost basis', 'Frequency']);
  const lists = [settings.lines.map((l) => l.name), settings.departments.map((d) => d.name), settings.locations.map((l) => l.name), Object.values(BENEFIT_BASES).map((b) => b.label), Object.values(FREQUENCIES).map((f) => f.label)];
  const longest = Math.max(...lists.map((l) => l.length));
  for (let i = 0; i < longest; i++) fillRow(names, lists.map((l) => l[i] ?? ''));
  return new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}

export interface ImportResult {
  rows: { kind: RowKind; data: BudgetRow['data'] }[];
  /** One line per value that could not be matched, so the person can correct the file. */
  warnings: string[];
  sheets: string[];
}

/** Read the fill-in sheets of a workbook. A sheet that is missing leaves that tab as it is. */
export async function parseBudgetWorkbook(bytes: Uint8Array, settings: BudgetSettings): Promise<ImportResult> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes.buffer as ArrayBuffer);
  const out: ImportResult = { rows: [], warnings: [], sheets: [] };
  for (const sheet of SHEETS) {
    const ws = wb.getWorksheet(sheet.name);
    if (!ws) continue;
    out.sheets.push(sheet.name);
    const heads = new Map<string, number>();
    ws.getRow(1).eachCell((c, n) => heads.set(text(c.value).toLowerCase(), n));
    ws.eachRow((row, n) => {
      if (n === 1) return;
      const data: Record<string, unknown> = {};
      let hasValue = false;
      for (const col of sheet.columns) {
        const at = heads.get(col.head.toLowerCase());
        const value = at ? row.getCell(at).value : null;
        if (text(value) !== '') hasValue = true;
        col.set(value, data as never, settings);
      }
      for (const f of sheet.monthFields) {
        const series = Array(12).fill(0) as number[];
        MONTHS.forEach((m, i) => {
          const at = heads.get(`${MONTH_PREFIX[f]} ${m}`.toLowerCase());
          if (at) series[i] = number(row.getCell(at).value);
        });
        data[f] = series;
      }
      if (!hasValue) return;
      out.rows.push({ kind: sheet.kind, data: data as unknown as BudgetRow['data'] });
      const lineAt = heads.get('master budget line');
      if (lineAt && text(row.getCell(lineAt).value) && !data.lineId) out.warnings.push(`${sheet.name} row ${n}: no budget line is named "${text(row.getCell(lineAt).value)}".`);
      const deptAt = heads.get('department');
      if (deptAt && text(row.getCell(deptAt).value) && !data.departmentId) out.warnings.push(`${sheet.name} row ${n}: no department is named "${text(row.getCell(deptAt).value)}".`);
    });
  }
  return out;
}

/* ------------------------------------------------------------------ actual cost files */

export interface ParsedActual {
  ledger: string;
  /** `YYYY-MM`. */
  period: string;
  amount: number;
  reason: string | null;
}

function parseCsv(content: string): string[][] {
  const rows: string[][] = [];
  let cell = '';
  let row: string[] = [];
  let quoted = false;
  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    if (quoted) {
      if (ch === '"' && content[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.replace(/\r$/, ''));
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

/** A month as `YYYY-MM`, from a date, `2027-04`, `Apr-27`, `Apr 2027` or a bare `Apr` in this year. */
function periodOf(value: unknown, settings: BudgetSettings): string {
  if (value instanceof Date) return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, '0')}`;
  const v = text(value);
  const iso = /^(\d{4})-(\d{1,2})/.exec(v);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}`;
  const named = /^([A-Za-z]{3})[A-Za-z]*[\s\-/']*(\d{2,4})?$/.exec(v);
  if (!named) return '';
  const m = monthNumber(named[1]);
  if (!m) return '';
  if (named[2]) return `${named[2].length === 2 ? `20${named[2]}` : named[2]}-${String(m).padStart(2, '0')}`;
  const year = m >= settings.fyStartMonth ? settings.fyStartYear : settings.fyStartYear + 1;
  return `${year}-${String(m).padStart(2, '0')}`;
}

/**
 * Read an accounts export (.xlsx or .csv, from Tally, Zoho or payroll). Two layouts work: one row
 * per ledger and month (columns Month, Ledger, Amount, and optionally Reason), or one row per
 * ledger with a column for each month.
 */
export async function parseActualsFile(bytes: Uint8Array, fileName: string, settings: BudgetSettings): Promise<ParsedActual[]> {
  let grid: unknown[][];
  if (/\.csv$/i.test(fileName)) grid = parseCsv(new TextDecoder().decode(bytes));
  else {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes.buffer as ArrayBuffer);
    const ws = wb.worksheets[0];
    grid = [];
    ws?.eachRow((row) => grid.push((row.values as unknown[]).slice(1)));
  }
  const headAt = grid.findIndex((row) => row.filter((c) => text(c) !== '').length >= 2);
  if (headAt < 0) return [];
  const heads = grid[headAt].map((c) => text(c).toLowerCase());
  const find = (...names: string[]) => heads.findIndex((h) => names.some((n) => h.includes(n)));
  const ledgerAt = Math.max(find('ledger', 'account', 'particular', 'line', 'head'), 0);
  const monthAt = find('month', 'period', 'date');
  const amountAt = find('amount', 'debit', 'value', 'actual');
  const reasonAt = find('reason', 'note', 'remark');
  const out: ParsedActual[] = [];
  if (monthAt >= 0 && amountAt >= 0) {
    for (const row of grid.slice(headAt + 1)) {
      const ledger = text(row[ledgerAt]);
      const period = periodOf(row[monthAt], settings);
      if (ledger && period) out.push({ ledger, period, amount: number(row[amountAt]), reason: reasonAt >= 0 ? text(row[reasonAt]) || null : null });
    }
    return out;
  }
  const monthColumns = grid[headAt].map((c, i) => ({ i, period: i === ledgerAt ? '' : periodOf(c, settings) })).filter((c) => c.period);
  for (const row of grid.slice(headAt + 1)) {
    const ledger = text(row[ledgerAt]);
    if (!ledger) continue;
    for (const c of monthColumns) {
      const amount = number(row[c.i]);
      if (amount) out.push({ ledger, period: c.period, amount, reason: null });
    }
  }
  return out;
}
