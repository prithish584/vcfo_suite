import ExcelJS from 'exceljs';
import { toneColor, toneSoft, type Tone } from '@/lib/doc-kit';
import { COLOR } from '@/lib/doc-kit/tokens';
import type { DocCells, DocColumn } from '@/lib/doc-kit/types';
import { addDataRow, addHeaderRow, addListSheet, addTitleBlock, applyPrintSetup, argb, autoWidth, PCT_FORMAT, XLSX_FONT, type TitleBlock } from '@/lib/doc-kit/xlsx';
import type { FilingReport, ReportRow } from './filing-report';
import {
  byClientDue,
  CADENCE_TITLE,
  CADENCES,
  cadenceOf,
  classifyOutcome,
  daysText,
  FY_MONTHS,
  FY_QUARTERS,
  monthCellText,
  OUTCOME_STATUS,
  plural,
  quarterCellText,
  type CadenceReport,
  type GridRow,
  type SlotOutcome,
} from './cadence';

/**
 * The Filing Status Report as Excel, in the PDF's order (owner, 11 Dec 2026: frequency first):
 * Summary, Needs attention, Monthly, Quarterly, Yearly, then Filings with every row. The Summary
 * counts are COUNTIFS formulas over the Filings sheet, so they follow when someone edits a row.
 * The grids colour each cell by its outcome, the same colours as the PDF's marks.
 */

const solid = (hex: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: argb(hex) } });
const font = (hex: string, bold = false, size = 10): Partial<ExcelJS.Font> => ({ name: XLSX_FONT, size, bold, color: { argb: argb(hex) } });
const hair = { style: 'thin', color: { argb: argb(COLOR.line) } } as const;

const SLOT_TONE: Record<SlotOutcome, Tone | null> = { 'on-time': 'positive', late: 'warning', overdue: 'danger', pending: 'muted', none: null };

/** The Filings sheet's columns. The Summary formulas read the Group and Status columns by letter. */
const FILING_COLUMNS: DocColumn[] = [
  { key: 'dueDate', label: 'Due', kind: 'date' },
  { key: 'group', label: 'Group' },
  { key: 'frequency', label: 'Frequency' },
  { key: 'area', label: 'Area' },
  { key: 'client', label: 'Client' },
  { key: 'filing', label: 'Filing' },
  { key: 'period', label: 'Period' },
  { key: 'filedOn', label: 'Filed on', kind: 'date' },
  { key: 'reference', label: 'Reference (ARN)' },
  { key: 'days', label: 'Days' },
  { key: 'outcome', label: 'Status', kind: 'status' },
  { key: 'proofFiles', label: 'Proof files', kind: 'number' },
];
const colLetter = (key: string) => String.fromCharCode(65 + FILING_COLUMNS.findIndex((c) => c.key === key));
const GROUP_COL = colLetter('group');
const STATUS_COL = colLetter('outcome');

/** The outcome columns of the Summary, with the Filings sheet's status word each counts. */
const SUMMARY_OUTCOMES: Array<{ key: string; label: string; word: string }> = [
  { key: 'onTime', label: 'On time', word: OUTCOME_STATUS['on-time'] },
  { key: 'late', label: 'Filed late', word: OUTCOME_STATUS.late },
  { key: 'overdue', label: 'Overdue', word: OUTCOME_STATUS.overdue },
  { key: 'pending', label: 'Pending', word: OUTCOME_STATUS.pending },
];

/** Write one cell's value and look. */
function put(cell: ExcelJS.Cell, value: ExcelJS.CellValue, o: { bold?: boolean; colour?: string; fill?: string; align?: 'left' | 'center' | 'right'; numFmt?: string } = {}) {
  cell.value = value;
  cell.font = font(o.colour ?? COLOR.ink, o.bold);
  if (o.fill) cell.fill = solid(o.fill);
  cell.alignment = { vertical: 'middle', horizontal: o.align ?? 'left', indent: o.align === 'center' ? 0 : 1, wrapText: false };
  cell.border = { bottom: hair };
  if (o.numFmt) cell.numFmt = o.numFmt;
}

function summarySheet(wb: ExcelJS.Workbook, m: CadenceReport, title: TitleBlock, filingRows: number) {
  const ws = wb.addWorksheet('Summary', { views: [{ showGridLines: false }] });
  const head = addTitleBlock(ws, title);
  const columns: DocColumn[] = [
    { key: 'group', label: 'Frequency' },
    { key: 'total', label: 'Filings', kind: 'number' },
    ...SUMMARY_OUTCOMES.map((o) => ({ key: o.key, label: o.label, kind: 'number' as const })),
    { key: 'share', label: 'On time %', kind: 'pct' },
  ];
  addHeaderRow(ws, head, columns);
  const first = head + 1;
  const range = (col: string) => `Filings!$${col}$${head + 1}:$${col}$${head + Math.max(filingRows, 1)}`;
  const cached = (c: CadenceReport['counts'][keyof CadenceReport['counts']]) => ({ total: c.total, onTime: c['on-time'], late: c.late, overdue: c.overdue, pending: c.pending });
  CADENCES.forEach((cad, i) => {
    const r = first + i;
    const row = ws.getRow(r);
    const counts = cached(m.counts[cad]);
    put(row.getCell(1), CADENCE_TITLE[cad], { bold: true, colour: COLOR.navy });
    put(row.getCell(2), { formula: `COUNTIFS(${range(GROUP_COL)},"${CADENCE_TITLE[cad]}")`, result: counts.total }, { align: 'right' });
    SUMMARY_OUTCOMES.forEach((o, j) => {
      const n = counts[o.key as keyof typeof counts];
      put(row.getCell(3 + j), { formula: `COUNTIFS(${range(GROUP_COL)},"${CADENCE_TITLE[cad]}",${range(STATUS_COL)},"${o.word}")`, result: n }, { align: 'right', colour: o.key === 'overdue' && n > 0 ? COLOR.danger : COLOR.ink, bold: o.key === 'overdue' && n > 0 });
    });
    const due = counts.onTime + counts.late + counts.overdue;
    put(row.getCell(7), { formula: `IFERROR(C${r}/(C${r}+D${r}+E${r}),"")`, result: due ? counts.onTime / due : '' }, { align: 'right', numFmt: PCT_FORMAT, bold: true, colour: COLOR.navy });
  });
  const total = first + CADENCES.length;
  const tr = ws.getRow(total);
  put(tr.getCell(1), 'Total', { bold: true, colour: COLOR.navy });
  for (let c = 2; c <= 6; c++) {
    const L = String.fromCharCode(64 + c);
    const sum = CADENCES.reduce((a, cad) => {
      const k = cached(m.counts[cad]);
      return a + (c === 2 ? k.total : (k[SUMMARY_OUTCOMES[c - 3]!.key as keyof typeof k] as number));
    }, 0);
    put(tr.getCell(c), { formula: `SUM(${L}${first}:${L}${total - 1})`, result: sum }, { bold: true, align: 'right' });
  }
  const all = CADENCES.map((cad) => cached(m.counts[cad])).reduce((a, k) => ({ onTime: a.onTime + k.onTime, due: a.due + k.onTime + k.late + k.overdue }), { onTime: 0, due: 0 });
  put(tr.getCell(7), { formula: `IFERROR(C${total}/(C${total}+D${total}+E${total}),"")`, result: all.due ? all.onTime / all.due : '' }, { bold: true, align: 'right', numFmt: PCT_FORMAT, colour: COLOR.navy });
  tr.eachCell({ includeEmpty: true }, (cell, n) => {
    if (n <= columns.length) cell.border = { top: { style: 'medium', color: { argb: argb(COLOR.navy) } }, bottom: hair };
  });
  const note = ws.getCell(total + 2, 1);
  note.value = 'On time % counts only filings already due: on time ÷ (on time + filed late + overdue). The counts are formulas over the Filings sheet.';
  note.font = font(COLOR.muted, false, 9);
  ws.getColumn(1).width = 16;
  for (let c = 2; c <= 7; c++) ws.getColumn(c).width = 13;
  applyPrintSetup(ws, { headerRow: head });
}

/** A grid sheet: Client, Filing, one column per month or quarter, then On time %. */
function gridSheet(wb: ExcelJS.Workbook, name: string, rows: GridRow[], slots: Array<{ label: string; width: number }>, now: number, oneClient: boolean, text: (c: GridRow['cells'][number]) => string, title: TitleBlock) {
  const ws = wb.addWorksheet(name, { views: [{ showGridLines: false }] });
  const head = addTitleBlock(ws, title);
  const names: DocColumn[] = [...(oneClient ? [] : [{ key: 'client', label: 'Client' }]), { key: 'filing', label: 'Filing' }];
  const columns: DocColumn[] = [...names, ...slots.map((s, i) => ({ key: `s${i}`, label: s.label, align: 'center' as const })), { key: 'share', label: 'On time %', kind: 'pct' }];
  addHeaderRow(ws, head, columns);
  if (now >= 0) ws.getRow(head).getCell(names.length + now + 1).fill = solid(COLOR.navy);
  rows.forEach((g, n) => {
    const r = head + 1 + n;
    const row = ws.getRow(r);
    const first = n === 0 || rows[n - 1]!.client !== g.client;
    let c = 1;
    if (!oneClient) put(row.getCell(c++), first ? g.client : '', { bold: true, colour: COLOR.navy });
    put(row.getCell(c++), g.filing);
    g.cells.forEach((cell) => {
      const tone = SLOT_TONE[cell.outcome];
      put(row.getCell(c++), text(cell), { align: 'center', colour: tone ? toneColor(tone) : COLOR.muted, fill: tone ? toneSoft(tone) : undefined, bold: cell.outcome === 'overdue' });
    });
    const due = g.counts['on-time'] + g.counts.late + g.counts.overdue;
    put(row.getCell(c), due ? g.counts['on-time'] / due : '', { align: 'right', numFmt: PCT_FORMAT, bold: true, colour: COLOR.navy });
    if (first && n > 0 && !oneClient) row.eachCell({ includeEmpty: true }, (cell, i) => {
      if (i <= columns.length) cell.border = { ...cell.border, top: { style: 'thin', color: { argb: argb(COLOR.navy) } } };
    });
  });
  names.forEach((_, i) => (ws.getColumn(i + 1).width = i === 0 && !oneClient ? 32 : 22));
  slots.forEach((s, i) => (ws.getColumn(names.length + i + 1).width = s.width));
  ws.getColumn(columns.length).width = 12;
  ws.views = [{ state: 'frozen', xSplit: names.length, ySplit: head, showGridLines: false }];
  applyPrintSetup(ws, { headerRow: head });
}

/** A plain list sheet from the kit, given columns and rows. */
function listSheet(wb: ExcelJS.Workbook, name: string, columns: DocColumn[], rows: DocCells[], title: TitleBlock) {
  const ws = addListSheet(wb, { name, columns, rows }, title);
  applyPrintSetup(ws, { headerRow: 5 });
  return ws;
}

const rowCells = (r: ReportRow, today: string): DocCells => ({
  dueDate: r.dueDate,
  group: CADENCE_TITLE[cadenceOf(r.frequency)],
  frequency: r.frequency,
  area: r.area,
  client: r.client,
  filing: r.filing,
  period: r.period,
  filedOn: r.filedOn,
  reference: r.reference,
  days: daysText(r, today),
  outcome: OUTCOME_STATUS[classifyOutcome(r, today)],
  proofFiles: r.proofFiles,
});

export type FilingWorkbookInput = {
  rows: readonly ReportRow[];
  report: FilingReport;
  model: CadenceReport;
  today: string;
  preparedOn: string;
};

export async function filingStatusWorkbook({ rows, report, model: m, today, preparedOn }: FilingWorkbookInput): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'VCFO Suite';
  wb.created = new Date();
  const title: TitleBlock = { title: report.meta.title, client: report.meta.client, period: m.fyLabel, preparedOn };
  const sorted = [...rows].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.client.localeCompare(b.client) || a.filing.localeCompare(b.filing));

  summarySheet(wb, m, title, sorted.length);

  const attentionColumns: DocColumn[] = [
    { key: 'group', label: 'Frequency' },
    ...(m.oneClient ? [] : [{ key: 'client', label: 'Client' }]),
    { key: 'filing', label: 'Filing' },
    { key: 'period', label: 'Period' },
    { key: 'due', label: 'Due', kind: 'date' },
    { key: 'days', label: 'Days' },
    { key: 'status', label: 'Status', kind: 'status' },
  ];
  listSheet(
    wb,
    'Needs attention',
    attentionColumns,
    m.attention.map((a) => ({
      group: CADENCE_TITLE[a.cadence],
      client: a.row.client,
      filing: a.row.filing,
      period: a.row.period,
      due: a.row.dueDate,
      days: a.kind === 'overdue' ? `${plural(a.days, 'day')} late` : a.days === 0 ? 'Today' : `in ${plural(a.days, 'day')}`,
      status: a.kind === 'overdue' ? 'Overdue' : 'Due soon',
    })),
    title,
  );

  const yy = (i: number) => String((i < 9 ? m.fyStart : m.fyStart + 1) % 100).padStart(2, '0');
  if (m.monthly.length)
    gridSheet(wb, 'Monthly', m.monthly, FY_MONTHS.map((mo, i) => ({ label: `${mo} ${yy(i)}`, width: 12 })), m.nowMonth, m.oneClient, monthCellText, { ...title, period: `Monthly · ${m.fyLabel}` });
  if (m.quarterly.length)
    gridSheet(wb, 'Quarterly', m.quarterly, FY_QUARTERS.map((q) => ({ label: `${q.label} ${q.months}`, width: 26 })), m.nowQuarter, m.oneClient, quarterCellText, { ...title, period: `Quarterly · ${m.fyLabel}` });

  const yearlyColumns: DocColumn[] = [
    ...(m.oneClient ? [] : [{ key: 'client', label: 'Client' }]),
    { key: 'filing', label: 'Filing' },
    { key: 'area', label: 'Area' },
    { key: 'period', label: 'Period' },
    { key: 'dueDate', label: 'Due', kind: 'date' },
    { key: 'filedOn', label: 'Filed on', kind: 'date' },
    { key: 'reference', label: 'Reference (ARN)' },
    { key: 'days', label: 'Days' },
    { key: 'outcome', label: 'Status', kind: 'status' },
  ];
  const yearly = [...m.rows.yearly, ...m.outside].sort(byClientDue);
  if (yearly.length) listSheet(wb, 'Yearly', yearlyColumns, yearly.map((r) => rowCells(r, today)), { ...title, period: `Yearly · ${m.fyLabel}` });

  // Filings: every row. Written with the kit's row helper so the Summary's formula ranges match it.
  const ws = wb.addWorksheet('Filings', { views: [{ showGridLines: false }] });
  const head = addTitleBlock(ws, title);
  addHeaderRow(ws, head, FILING_COLUMNS);
  sorted.forEach((r, i) => addDataRow(ws, head + 1 + i, FILING_COLUMNS, rowCells(r, today), { zebra: i % 2 === 1 }));
  autoWidth(ws, FILING_COLUMNS, { fromRow: head });
  applyPrintSetup(ws, { headerRow: head });

  return Buffer.from(await wb.xlsx.writeBuffer());
}
