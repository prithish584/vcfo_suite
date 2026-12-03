import type ExcelJS from 'exceljs';
import { hex } from './palette';
import { colLetter, SWITCH_TYPES, type CellRange, type SwitchType } from './charts';

/**
 * MIS report — the cells behind a switchable chart (owner, 3 Dec 2026: every chart has a "Chart type"
 * dropdown that redraws it as a Donut, Pie, Bar, Column, Line or Area, without macros).
 *
 * For one chart this writes, at `at` (hidden columns), one block of helper cells per type: the
 * category labels, blank unless that type is picked, and per series the values, `#N/A` unless that
 * type is picked, so only the picked layer of the stacked charts draws anything. The rules:
 * - Donut and Pie take only the positive values (`IF(v>0, v, NA())`), never absolute values, since a
 *   slice cannot be negative; Bar, Column, Line and Area take the signed figures.
 * - Pie takes the first series only; Donut draws every series as its own ring.
 * - Each formula caches the figure it gives for `chosen`, so a program that does not recalculate
 *   (and the tests) sees the picked type.
 */

export type SwitchHelperInput = {
  /** The sheet's name, for the ranges returned. */
  sheet: string;
  /** The dropdown cell, as an absolute reference on the same sheet, e.g. `$R$12`. */
  typeCell: string;
  /** The type picked when the file is written. */
  chosen: SwitchType;
  /** Per point, the absolute reference of its label cell. */
  labelCells: string[];
  /** Per series, per point, the absolute reference of its value cell. */
  valueCells: string[][];
  /** The labels and values those cells hold now (null where a value is #N/A or missing). */
  cached: { labels: string[]; values: Array<Array<number | null>> };
  /** The top-left cell of the helper block (1-based), in columns that are hidden. */
  at: { col: number; row: number };
  /**
   * Per series, per point, a number format for that point's helper value cell in every type's block,
   * so a chart whose data labels take each cell's own format shows a negative amount with its minus
   * sign (a one-section format) and a positive one in the Indian grouping. Left out, the cells keep
   * the sheet's general format.
   */
  formats?: string[][];
  /**
   * Other cells for Donut and Pie to draw, when the chart's own figures make no sense as slices (the
   * revenue-to-profit walk's running figures, say, where the slices should be how revenue was used).
   * The Donut and Pie blocks then read their labels and values from these, by the same rules (only
   * figures above zero, Pie the first series only), and their ranges are sized to these points. A
   * series the round source lacks gets a column of #N/A.
   */
  roundSource?: RoundSource;
  /**
   * Other cells for Bar and Column to draw, when the chart's own figures suit a line but not bars (the
   * revenue-to-profit walk: a line of the running figure, but bars of each step's own signed amount).
   * The Bar and Column blocks then read their labels and values from these, signed as they are, and
   * their ranges are sized to these points. Line and Area keep the chart's own cells.
   */
  barSource?: RoundSource;
};

/** The cells Donut and Pie, or Bar and Column, draw instead of the chart's own (see `roundSource` and `barSource`). */
export type RoundSource = {
  labelCells: string[];
  valueCells: string[][];
  cached: { labels: string[]; values: Array<Array<number | null>> };
  formats?: string[][];
};

export type SwitchHelpers = {
  categoriesRef: Record<SwitchType, CellRange>;
  /** Per series, per type, the helper range of its values. */
  valuesRef: Array<Record<SwitchType, CellRange>>;
  /** How many columns the block takes, so the next block can start after it. */
  width: number;
};

/** The types that draw slices, which cannot be negative. */
const ROUND: SwitchType[] = ['Donut', 'Pie'];
const NA: ExcelJS.CellErrorValue = { error: '#N/A' };

/**
 * The figure a helper cell gives for `type` when that type is picked: the signed figure for Bar,
 * Column, Line and Area; for Donut and Pie only a figure above zero; for Pie only the first series.
 * Null stands for #N/A. Pure, so the workbook can cache the same figures in a chart.
 */
export function switchedValue(type: SwitchType, value: number | null | undefined, series: number): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  if (type === 'Pie' && series > 0) return null;
  if (ROUND.includes(type) && !(value > 0)) return null;
  return value;
}

/** Every series' figures as the picked type draws them (see `switchedValue`). */
export function switchedValues(type: SwitchType, values: Array<Array<number | null>>): Array<Array<number | null>> {
  return values.map((vs, s) => vs.map((v) => switchedValue(type, v, s)));
}

/** A formula cell with its cached result, #N/A where the figure is null. */
const formulaCell = (formula: string, result: string | number | null): ExcelJS.CellFormulaValue => ({ formula, result: result === null ? NA : result });

/**
 * Writes the helper cells of one switchable chart: from `at`, one block per type in `SWITCH_TYPES`'
 * order, each a labels column and then one column per series, one row per point. Bar and Column read
 * `barSource` and Donut and Pie read `roundSource` when given, and their blocks are as long as its points.
 */
export function writeSwitchHelpers(ws: ExcelJS.Worksheet, input: SwitchHelperInput): SwitchHelpers {
  const { sheet, typeCell, chosen, at, roundSource, barSource } = input;
  const own: RoundSource = { labelCells: input.labelCells, valueCells: input.valueCells, cached: input.cached, formats: input.formats };
  const seriesCount = input.valueCells.length;
  const blockWidth = 1 + seriesCount;
  const categoriesRef = {} as Record<SwitchType, CellRange>;
  const valuesRef = Array.from({ length: seriesCount }, () => ({}) as Record<SwitchType, CellRange>);

  SWITCH_TYPES.forEach((type, t) => {
    const round = ROUND.includes(type);
    const src = round && roundSource ? roundSource : (type === 'Bar' || type === 'Column') && barSource ? barSource : own;
    const points = src.labelCells.length;
    const range = (col: number): CellRange => ({ sheet, col, firstRow: at.row, lastRow: at.row + Math.max(points, 1) - 1 });
    const col0 = at.col + t * blockWidth;
    const picked = type === chosen;
    const when = `${typeCell}="${type}"`;
    categoriesRef[type] = range(col0);
    src.labelCells.forEach((ref, i) => {
      ws.getCell(at.row + i, col0).value = formulaCell(`IF(${when},${ref}&"","")`, picked ? (src.cached.labels[i] ?? '') : '');
    });
    for (let s = 0; s < seriesCount; s++) {
      const col = col0 + 1 + s;
      valuesRef[s][type] = range(col);
      const refs = src.valueCells[s];
      for (let i = 0; i < points; i++) {
        const v = refs?.[i];
        const result = picked && v ? switchedValue(type, src.cached.values[s]?.[i], s) : null;
        // Pie draws the first series only, so its other columns hold #N/A whatever is picked, as does a series the round source lacks.
        const formula = !v || (type === 'Pie' && s > 0) ? 'NA()' : round ? `IF(${when},IF(AND(ISNUMBER(${v}),${v}>0),${v},NA()),NA())` : `IF(${when},${v},NA())`;
        const cell = ws.getCell(at.row + i, col);
        cell.value = formulaCell(formula, result);
        const fmt = src.formats?.[s]?.[i];
        if (fmt) cell.numFmt = fmt;
      }
    }
  });

  return { categoriesRef, valuesRef, width: SWITCH_TYPES.length * blockWidth };
}

/** `$R$12` for row 12 of column 18, the form `SwitchHelperInput.typeCell` and the formulas want. */
export const absRef = (row: number, col: number) => `$${colLetter(col)}$${row}`;

/** The picker's number format: the type, then a ▾, so the cell reads "Donut ▾". */
export const PICKER_FORMAT = '@" ▾"';

/** The label beside the picker in the chart card's title bar. */
export const PICKER_LABEL = '▸ Change chart';

/** The brand colour the chart type picker is drawn in (`docs/design/design-tokens.json`, `brand`). */
export const PICKER_BRAND = hex('brand');
const edge: Partial<ExcelJS.Border> = { style: 'medium', color: { argb: `FF${PICKER_BRAND}` } };
/** The picker's outline: a medium brand-blue line on every side. A merged picker gives it to each of its cells. */
export const PICKER_BORDER: Partial<ExcelJS.Borders> = { top: edge, bottom: edge, left: edge, right: edge };

/**
 * Makes `cell` the chart's "Chart type" dropdown: a list of the six types, `chosen` shown, drawn as a
 * button in the chart card's title bar (owner, 3 Dec 2026, option 14A): white, a medium brand-blue
 * outline, bold brand-blue text and a ▾ after the type, with an input prompt. The ▾ comes from the
 * number format, so the cell's value stays the type the formulas test.
 */
export function typeDropdown(cell: ExcelJS.Cell, chosen: SwitchType): void {
  cell.value = chosen;
  cell.numFmt = PICKER_FORMAT;
  cell.font = { name: 'Roboto', size: 10, bold: true, color: { argb: `FF${PICKER_BRAND}` } };
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
  cell.border = PICKER_BORDER;
  cell.alignment = { vertical: 'middle', horizontal: 'center', shrinkToFit: true };
  cell.protection = { locked: false };
  cell.dataValidation = {
    type: 'list',
    allowBlank: false,
    formulae: [`"${SWITCH_TYPES.join(',')}"`],
    showErrorMessage: true,
    errorTitle: 'Chart type',
    error: 'Pick one of the six chart types: Donut, Pie, Bar, Column, Line or Area.',
    showInputMessage: true,
    promptTitle: 'Chart type',
    prompt: 'Pick how this chart is drawn: Donut, Pie, Bar, Column, Line or Area.',
  };
}
