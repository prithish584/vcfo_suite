// @vitest-environment node
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { SWITCH_TYPES, type SwitchType } from './charts';
import { absRef, switchedValue, switchedValues, typeDropdown, writeSwitchHelpers, type SwitchHelperInput } from './switch';

/** A sheet with three points and two series in columns A to C, and the dropdown in E2. */
function sheet(chosen: SwitchType = 'Bar') {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Data');
  const labels = ['Alpha', 'Beta', 'Gamma'];
  const values = [
    [100, -40, 0],
    [80, 20, null],
  ];
  labels.forEach((l, i) => {
    ws.getCell(3 + i, 1).value = l;
    ws.getCell(3 + i, 2).value = values[0][i];
    ws.getCell(3 + i, 3).value = values[1][i];
  });
  const input: SwitchHelperInput = {
    sheet: 'Data',
    typeCell: '$E$2',
    chosen,
    labelCells: labels.map((_, i) => absRef(3 + i, 1)),
    valueCells: [labels.map((_, i) => absRef(3 + i, 2)), labels.map((_, i) => absRef(3 + i, 3))],
    cached: { labels, values },
    at: { col: 10, row: 3 },
  };
  return { wb, ws, input };
}

const formulaOf = (ws: ExcelJS.Worksheet, row: number, col: number) => (ws.getCell(row, col).value as { formula: string }).formula;
const resultOf = (ws: ExcelJS.Worksheet, row: number, col: number) => (ws.getCell(row, col).value as { result: unknown }).result;

describe('switchable chart helpers', () => {
  it('gives each type the figures it can draw: signed for Bar to Area, only above zero for slices, the first series only for Pie', () => {
    expect(switchedValue('Bar', -40, 0)).toBe(-40);
    expect(switchedValue('Area', 0, 1)).toBe(0);
    expect(switchedValue('Donut', -40, 0)).toBeNull();
    expect(switchedValue('Donut', 0, 0)).toBeNull();
    expect(switchedValue('Donut', 20, 1)).toBe(20);
    expect(switchedValue('Pie', 100, 0)).toBe(100);
    expect(switchedValue('Pie', 80, 1)).toBeNull();
    expect(switchedValue('Line', null, 0)).toBeNull();
    expect(
      switchedValues('Pie', [
        [5, -1],
        [3, 4],
      ]),
    ).toEqual([
      [5, null],
      [null, null],
    ]);
  });

  it('writes one block per type from `at`: a labels column, then one column per series, one row per point', () => {
    const { ws, input } = sheet();
    const h = writeSwitchHelpers(ws, input);
    expect(h.width).toBe(SWITCH_TYPES.length * 3);
    SWITCH_TYPES.forEach((type, t) => {
      const col = 10 + t * 3;
      expect(h.categoriesRef[type]).toEqual({ sheet: 'Data', col, firstRow: 3, lastRow: 5 });
      expect(h.valuesRef[0][type]).toEqual({ sheet: 'Data', col: col + 1, firstRow: 3, lastRow: 5 });
      expect(h.valuesRef[1][type]).toEqual({ sheet: 'Data', col: col + 2, firstRow: 3, lastRow: 5 });
      expect(formulaOf(ws, 4, col)).toBe(`IF($E$2="${type}",$A$4&"","")`);
    });
    // Nothing is written past the block.
    expect(ws.getCell(3, 10 + h.width).value).toBeNull();
  });

  it('writes signed figures for Bar, Column, Line and Area, and only figures above zero for Donut and Pie', () => {
    const { ws, input } = sheet();
    writeSwitchHelpers(ws, input);
    const col = (type: SwitchType) => 10 + SWITCH_TYPES.indexOf(type) * 3;
    for (const type of ['Bar', 'Column', 'Line', 'Area'] as SwitchType[]) {
      expect(formulaOf(ws, 4, col(type) + 1)).toBe(`IF($E$2="${type}",$B$4,NA())`);
      expect(formulaOf(ws, 4, col(type) + 2)).toBe(`IF($E$2="${type}",$C$4,NA())`);
    }
    expect(formulaOf(ws, 4, col('Donut') + 1)).toBe('IF($E$2="Donut",IF(AND(ISNUMBER($B$4),$B$4>0),$B$4,NA()),NA())');
    expect(formulaOf(ws, 4, col('Donut') + 2)).toBe('IF($E$2="Donut",IF(AND(ISNUMBER($C$4),$C$4>0),$C$4,NA()),NA())');
    expect(formulaOf(ws, 3, col('Pie') + 1)).toBe('IF($E$2="Pie",IF(AND(ISNUMBER($B$3),$B$3>0),$B$3,NA()),NA())');
    // Pie draws the first series only: the second series' column is #N/A whatever is picked.
    for (let r = 3; r <= 5; r++) expect(formulaOf(ws, r, col('Pie') + 2)).toBe('NA()');
  });

  it('caches the picked type’s labels and figures, and blank labels and #N/A for every other type', () => {
    const na = { error: '#N/A' };
    const { ws, input } = sheet('Bar');
    writeSwitchHelpers(ws, input);
    const col = (type: SwitchType) => 10 + SWITCH_TYPES.indexOf(type) * 3;
    expect([3, 4, 5].map((r) => resultOf(ws, r, col('Bar')))).toEqual(['Alpha', 'Beta', 'Gamma']);
    // exceljs keeps no cached result that is 0 or blank (it drops a falsy result), so the 0 reads back as none.
    expect([3, 4, 5].map((r) => resultOf(ws, r, col('Bar') + 1))).toEqual([100, -40, undefined]);
    expect([3, 4, 5].map((r) => resultOf(ws, r, col('Bar') + 2))).toEqual([80, 20, na]);
    for (const type of SWITCH_TYPES.filter((t) => t !== 'Bar')) {
      expect([3, 4, 5].map((r) => resultOf(ws, r, col(type)))).toEqual([undefined, undefined, undefined]);
      expect([3, 4, 5].map((r) => resultOf(ws, r, col(type) + 1))).toEqual([na, na, na]);
    }

    const donut = sheet('Donut');
    writeSwitchHelpers(donut.ws, donut.input);
    expect([3, 4, 5].map((r) => resultOf(donut.ws, r, col('Donut') + 1))).toEqual([100, na, na]);
    expect([3, 4, 5].map((r) => resultOf(donut.ws, r, col('Donut') + 2))).toEqual([80, 20, na]);

    const pie = sheet('Pie');
    writeSwitchHelpers(pie.ws, pie.input);
    expect([3, 4, 5].map((r) => resultOf(pie.ws, r, col('Pie')))).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect([3, 4, 5].map((r) => resultOf(pie.ws, r, col('Pie') + 1))).toEqual([100, na, na]);
    expect([3, 4, 5].map((r) => resultOf(pie.ws, r, col('Pie') + 2))).toEqual([na, na, na]);
  });

  it('keeps the formulas and their cached results, #N/A included, through a saved file', async () => {
    const { wb, ws, input } = sheet('Line');
    writeSwitchHelpers(ws, input);
    const back = new ExcelJS.Workbook();
    await back.xlsx.load((await wb.xlsx.writeBuffer()) as ArrayBuffer);
    const rs = back.getWorksheet('Data')!;
    const line = 10 + SWITCH_TYPES.indexOf('Line') * 3;
    expect(rs.getCell(4, line + 1).value).toEqual({ formula: 'IF($E$2="Line",$B$4,NA())', result: -40 });
    expect(rs.getCell(5, line + 2).value).toEqual({ formula: 'IF($E$2="Line",$C$5,NA())', result: { error: '#N/A' } });
    expect(rs.getCell(3, line).value).toEqual({ formula: 'IF($E$2="Line",$A$3&"","")', result: 'Alpha' });
  });

  it('gives every type’s value cell of a point the number format given for it, and leaves the labels alone', () => {
    const { ws, input } = sheet();
    const formats = [
      ['#,##0.00', '-#,##0.00', '0.00"%"'],
      ['0.0', '0.0', '0.0'],
    ];
    writeSwitchHelpers(ws, { ...input, formats });
    SWITCH_TYPES.forEach((_, t) => {
      const col = 10 + t * 3;
      expect([3, 4, 5].map((r) => ws.getCell(r, col + 1).numFmt)).toEqual(formats[0]);
      expect([3, 4, 5].map((r) => ws.getCell(r, col + 2).numFmt)).toEqual(formats[1]);
      expect(ws.getCell(3, col).numFmt).toBeUndefined();
    });
    // Without formats the cells keep the general format.
    const plain = sheet();
    writeSwitchHelpers(plain.ws, plain.input);
    expect(plain.ws.getCell(3, 11).numFmt).toBeUndefined();
  });

  it('lets Donut and Pie draw other cells (a round source), by the same rules, sized to its points', () => {
    const { ws, input } = sheet('Donut');
    // Four slices in columns F and G, one below zero; the round source has one series where the chart has two.
    const slices = ['Use one', 'Use two', 'Use three', 'Loss'];
    const figures = [50, 30, 20, -10];
    slices.forEach((l, i) => {
      ws.getCell(3 + i, 6).value = l;
      ws.getCell(3 + i, 7).value = figures[i];
    });
    const roundSource = {
      labelCells: slices.map((_, i) => absRef(3 + i, 6)),
      valueCells: [slices.map((_, i) => absRef(3 + i, 7))],
      cached: { labels: slices, values: [figures] },
      formats: [figures.map(() => '#,##0.00')],
    };
    const h = writeSwitchHelpers(ws, { ...input, roundSource });
    const col = (type: SwitchType) => 10 + SWITCH_TYPES.indexOf(type) * 3;
    const na = { error: '#N/A' };
    for (const type of ['Donut', 'Pie'] as SwitchType[]) {
      expect(h.categoriesRef[type]).toEqual({ sheet: 'Data', col: col(type), firstRow: 3, lastRow: 6 });
      expect(h.valuesRef[0][type]).toEqual({ sheet: 'Data', col: col(type) + 1, firstRow: 3, lastRow: 6 });
      expect(h.valuesRef[1][type]).toEqual({ sheet: 'Data', col: col(type) + 2, firstRow: 3, lastRow: 6 });
      expect(formulaOf(ws, 6, col(type))).toBe(`IF($E$2="${type}",$F$6&"","")`);
      expect(formulaOf(ws, 6, col(type) + 1)).toBe(`IF($E$2="${type}",IF(AND(ISNUMBER($G$6),$G$6>0),$G$6,NA()),NA())`);
      expect(ws.getCell(6, col(type) + 1).numFmt).toBe('#,##0.00');
      // The second series has no cells in the round source, so its column is #N/A.
      for (let r = 3; r <= 6; r++) expect(formulaOf(ws, r, col(type) + 2)).toBe('NA()');
    }
    // Donut is picked: it caches the round source's slices above zero, and the loss as #N/A.
    expect([3, 4, 5, 6].map((r) => resultOf(ws, r, col('Donut')))).toEqual(slices);
    expect([3, 4, 5, 6].map((r) => resultOf(ws, r, col('Donut') + 1))).toEqual([50, 30, 20, na]);
    // Bar, Column, Line and Area keep the chart's own three points.
    for (const type of ['Bar', 'Column', 'Line', 'Area'] as SwitchType[]) {
      expect(h.categoriesRef[type].lastRow).toBe(5);
      expect(formulaOf(ws, 3, col(type))).toBe(`IF($E$2="${type}",$A$3&"","")`);
      expect(formulaOf(ws, 5, col(type) + 1)).toBe(`IF($E$2="${type}",$B$5,NA())`);
      expect(ws.getCell(6, col(type)).value).toBeNull();
    }
    expect(h.width).toBe(SWITCH_TYPES.length * 3);
  });

  it('lets Bar and Column draw other cells (a bar source), signed as they are, while Line and Area keep the chart’s own', () => {
    const { ws, input } = sheet('Column');
    // Four signed steps in columns F and G; the bar source has one series where the chart has two.
    const steps = ['Start', 'Less', 'More', 'End'];
    const amounts = [50, -30, 10, 30];
    steps.forEach((l, i) => {
      ws.getCell(3 + i, 6).value = l;
      ws.getCell(3 + i, 7).value = amounts[i];
    });
    const barSource = {
      labelCells: steps.map((_, i) => absRef(3 + i, 6)),
      valueCells: [steps.map((_, i) => absRef(3 + i, 7))],
      cached: { labels: steps, values: [amounts] },
      formats: [amounts.map((v) => (v < 0 ? '-#,##0.00' : '#,##0.00'))],
    };
    const h = writeSwitchHelpers(ws, { ...input, barSource });
    const col = (type: SwitchType) => 10 + SWITCH_TYPES.indexOf(type) * 3;
    const na = { error: '#N/A' };
    for (const type of ['Bar', 'Column'] as SwitchType[]) {
      expect(h.categoriesRef[type]).toEqual({ sheet: 'Data', col: col(type), firstRow: 3, lastRow: 6 });
      expect(h.valuesRef[0][type]).toEqual({ sheet: 'Data', col: col(type) + 1, firstRow: 3, lastRow: 6 });
      expect(formulaOf(ws, 4, col(type))).toBe(`IF($E$2="${type}",$F$4&"","")`);
      // Signed: no positive-only rule.
      expect(formulaOf(ws, 4, col(type) + 1)).toBe(`IF($E$2="${type}",$G$4,NA())`);
      expect(ws.getCell(4, col(type) + 1).numFmt).toBe('-#,##0.00');
      for (let r = 3; r <= 6; r++) expect(formulaOf(ws, r, col(type) + 2)).toBe('NA()');
    }
    // Column is picked: it caches the bar source's labels and signed figures.
    expect([3, 4, 5, 6].map((r) => resultOf(ws, r, col('Column')))).toEqual(steps);
    expect([3, 4, 5, 6].map((r) => resultOf(ws, r, col('Column') + 1))).toEqual([50, -30, 10, 30]);
    expect([3, 4, 5, 6].map((r) => resultOf(ws, r, col('Bar') + 1))).toEqual([na, na, na, na]);
    // Line and Area keep the chart's own three points; Donut and Pie too, with no round source.
    for (const type of ['Line', 'Area', 'Donut', 'Pie'] as SwitchType[]) {
      expect(h.categoriesRef[type].lastRow).toBe(5);
      expect(formulaOf(ws, 3, col(type))).toBe(`IF($E$2="${type}",$A$3&"","")`);
      expect(ws.getCell(6, col(type)).value).toBeNull();
    }
    // Both sources together: each pair of types reads its own.
    const both = sheet('Line');
    writeSwitchHelpers(both.ws, { ...both.input, barSource, roundSource: { ...barSource, labelCells: barSource.labelCells.slice(0, 2), valueCells: [barSource.valueCells[0].slice(0, 2)] } });
    expect(formulaOf(both.ws, 6, col('Bar'))).toBe('IF($E$2="Bar",$F$6&"","")');
    expect(formulaOf(both.ws, 4, col('Donut'))).toBe('IF($E$2="Donut",$F$4&"","")');
    expect(both.ws.getCell(5, col('Donut')).value).toBeNull();
    expect(formulaOf(both.ws, 5, col('Line'))).toBe('IF($E$2="Line",$A$5&"","")');
  });

  it('makes a cell the Chart type dropdown: the six types, the picked one shown, drawn as a brand-blue button', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Data');
    typeDropdown(ws.getCell('E2'), 'Column');
    const back = new ExcelJS.Workbook();
    await back.xlsx.load((await wb.xlsx.writeBuffer()) as ArrayBuffer);
    const cell = back.getWorksheet('Data')!.getCell('E2');
    expect(cell.value).toBe('Column');
    // "Column ▾": the ▾ comes from the number format, so the value stays the type.
    expect(cell.numFmt).toBe('@" ▾"');
    expect(cell.dataValidation).toMatchObject({
      type: 'list',
      formulae: ['"Donut,Pie,Bar,Column,Line,Area"'],
      showInputMessage: true,
      prompt: 'Pick how this chart is drawn: Donut, Pie, Bar, Column, Line or Area.',
    });
    expect(cell.font).toMatchObject({ bold: true, color: { argb: 'FF625BFF' } });
    expect((cell.fill as ExcelJS.FillPattern).fgColor).toEqual({ argb: 'FFFFFFFF' });
    for (const side of ['top', 'bottom', 'left', 'right'] as const) expect(cell.border[side]).toEqual({ style: 'medium', color: { argb: 'FF625BFF' } });
    expect(cell.protection?.locked).toBe(false);
  });
});
