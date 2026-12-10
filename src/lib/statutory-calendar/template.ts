import ExcelJS from 'exceljs';
import { COLOR, preparedOnIST, type DocColumn } from '@/lib/doc-kit';
import { addDataRow, addHeaderRow, addTitleBlock, applyPrintSetup, argb, DATE_FORMAT, FIRST_TABLE_ROW, XLSX_FONT } from '@/lib/doc-kit/xlsx';
import { standardDownloadName } from '@/lib/files/download-name';

import type { StatutoryDeadline } from '@/data/statutory-calendar-fy2627';
import { ACT_OPTIONS, APPLIES_TO_OPTIONS, templateActLabel, templateAppliesTo } from './acts';

/**
 * STATUTORY CALENDAR TEMPLATE — the workbook an admin downloads, fills in and imports.
 *
 * Styled with the SBC document kit (orange head row, navy title, zebra rows). The
 * Calendar sheet keeps its single header row at row 1 with the five columns the parser reads
 * (`parse.ts`) and its dropdowns; the Instructions sheet carries the title block and repeats the rules.
 * Given deadlines, it fills the Calendar sheet with them, so an admin can start next year from this one.
 */

export const TEMPLATE_SHEET = 'Calendar';
export const TEMPLATE_HEADERS = ['Due Date', 'Act', 'Compliance', 'Applies To', 'Note'] as const;

/** Rows that carry the dropdowns and date check, beyond any rows already filled in. */
const VALIDATED_ROWS = 1500;
const INSTRUCTIONS_FIRST_ROW = FIRST_TABLE_ROW;
const SHEET_COLUMNS: readonly DocColumn[] = [
  { key: 'date', label: TEMPLATE_HEADERS[0], kind: 'date', align: 'left' },
  { key: 'act', label: TEMPLATE_HEADERS[1] },
  { key: 'title', label: TEMPLATE_HEADERS[2] },
  { key: 'scope', label: TEMPLATE_HEADERS[3] },
  { key: 'note', label: TEMPLATE_HEADERS[4] },
];

type ValidationSheet = { dataValidations: { add(address: string, validation: ExcelJS.DataValidation): void } };

function addCalendarSheet(workbook: ExcelJS.Workbook, deadlines: readonly StatutoryDeadline[]) {
  const sheet = workbook.addWorksheet(TEMPLATE_SHEET, {
    views: [{ state: 'frozen', ySplit: 1, activeCell: 'A2' }],
  });
  sheet.columns = [
    { key: 'date', width: 14 },
    { key: 'act', width: 20 },
    { key: 'title', width: 62 },
    { key: 'scope', width: 13 },
    { key: 'note', width: 48 },
  ];

  addHeaderRow(sheet, 1, SHEET_COLUMNS);
  sheet.views = [{ state: 'frozen', ySplit: 1, activeCell: 'A2', showGridLines: true }];

  deadlines.forEach((d, i) => {
    addDataRow(sheet, i + 2, SHEET_COLUMNS, { date: d.date, act: templateActLabel(d), title: d.title, scope: templateAppliesTo(d.scope), note: d.note ?? '' }, { zebra: i % 2 === 1 });
  });

  const last = Math.max(deadlines.length + 1, VALIDATED_ROWS);
  sheet.getColumn(1).numFmt = DATE_FORMAT;
  applyPrintSetup(sheet, { headerRow: 1 });

  const validations = (sheet as unknown as ValidationSheet).dataValidations;
  validations.add(`A2:A${last}`, {
    type: 'date',
    operator: 'greaterThan',
    allowBlank: true,
    formulae: [new Date(Date.UTC(2000, 0, 1))],
    showErrorMessage: true,
    errorStyle: 'stop',
    errorTitle: 'Due Date',
    error: 'Enter a date, for example 07-Apr-2027.',
  });
  validations.add(`B2:B${last}`, {
    type: 'list',
    allowBlank: true,
    formulae: [`"${ACT_OPTIONS.map((o) => o.label).join(',')}"`],
    showErrorMessage: true,
    errorStyle: 'stop',
    errorTitle: 'Act',
    error: 'Pick an Act from the list.',
  });
  validations.add(`D2:D${last}`, {
    type: 'list',
    allowBlank: true,
    formulae: [`"${APPLIES_TO_OPTIONS.join(',')}"`],
    showErrorMessage: true,
    errorStyle: 'stop',
    errorTitle: 'Applies To',
    error: 'Pick All, Company or LLP.',
  });
}

const INSTRUCTIONS: readonly [string, string][] = [
  ['How to use this file', ''],
  ['1', 'Fill one row on the Calendar sheet for each deadline. Leave no blank rows between deadlines.'],
  ['2', 'In VCFO Suite, open Compliances, then Calendar, and choose Import calendar.'],
  ['3', 'Pick the financial year the file is for, choose this file, and check it. Fix any rows the app lists, then publish.'],
  ['4', 'Publishing replaces the whole calendar for that financial year.'],
  ['', ''],
  ['Column', 'What goes in it'],
  ['Due Date', 'Required. A date inside the financial year you pick at import (1 April to 31 March), for example 07-Apr-2027.'],
  ['Act', `Required. One of: ${ACT_OPTIONS.map((o) => o.label).join(', ')}.`],
  ['Compliance', 'Required. The form or filing name, as it should appear on the calendar. Up to 300 characters.'],
  ['Applies To', 'Optional. All, Company or LLP. Blank means All, except that an MCA row left blank is treated as Company.'],
  ['Note', 'Optional. The footnote for this line, written out in full, for example "Taxpayers having aggregate turnover more than INR 50 Mn".'],
  ['', ''],
  ['Not in this file', 'The financial year (picked at import), month headings, and the highlighted calendar grid. The app works these out from the dates.'],
];

const ink = { name: XLSX_FONT, size: 10, color: { argb: argb(COLOR.ink) } } as const;
const bold = { ...ink, bold: true } as const;

function addInstructionsSheet(workbook: ExcelJS.Workbook) {
  const sheet = workbook.addWorksheet('Instructions', { views: [{ showGridLines: false }] });
  sheet.columns = [{ width: 18 }, { width: 110 }];
  addTitleBlock(sheet, { title: 'Statutory calendar import template', client: 'SBC', preparedOn: preparedOnIST() });
  INSTRUCTIONS.forEach(([a, b], i) => {
    const row = sheet.getRow(INSTRUCTIONS_FIRST_ROW + i);
    row.values = [a, b];
    row.getCell(1).font = a && i !== 0 ? bold : ink;
    row.getCell(2).font = ink;
    row.getCell(2).alignment = { wrapText: true, vertical: 'top' };
    row.getCell(1).alignment = { vertical: 'top' };
  });
  sheet.getRow(INSTRUCTIONS_FIRST_ROW).getCell(1).font = { ...bold, size: 12, color: { argb: argb(COLOR.navy) } };
  const head = sheet.getRow(INSTRUCTIONS_FIRST_ROW + 6);
  head.eachCell((cell) => {
    cell.font = { ...bold, color: { argb: argb(COLOR.white) } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb(COLOR.orange) } };
  });
  applyPrintSetup(sheet, { orientation: 'landscape' });
}

/** The template as .xlsx bytes, filled with `deadlines` when given. */
export async function buildStatutoryCalendarWorkbook(
  deadlines: readonly StatutoryDeadline[] = [],
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'VCFO Suite';
  workbook.created = new Date();
  addCalendarSheet(workbook, deadlines);
  addInstructionsSheet(workbook);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

/** GL-08: `Statutory-Calendar-<FY or Template>_SBC_<DD-MM-YYYY>.xlsx`; the firm stands in for the client. */
export function statutoryCalendarFileName(fyLabel?: string, on: Date = new Date()): string {
  return standardDownloadName(`Statutory Calendar ${fyLabel || 'Template'}`, 'SBC', 'xlsx', on);
}
