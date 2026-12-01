import ExcelJS from 'exceljs';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { lineChart } from './charts';
import { addCharts, insertDrawingElement } from './inject';

describe('insertDrawingElement', () => {
  it('goes after the page set-up, not inside a data bar rule’s own extLst', () => {
    const sheet =
      '<worksheet xmlns="x" xmlns:r="r"><sheetData/><conditionalFormatting sqref="F2:F4"><cfRule type="dataBar"><dataBar/><extLst><ext/></extLst></cfRule></conditionalFormatting>' +
      '<pageMargins left="1"/><pageSetup orientation="landscape"/><extLst><ext/></extLst></worksheet>';
    const out = insertDrawingElement(sheet, 'rId7');
    expect(out).toContain('<pageSetup orientation="landscape"/><drawing r:id="rId7"/><extLst>');
    expect(out.indexOf('<drawing')).toBeGreaterThan(out.indexOf('</conditionalFormatting>'));
  });

  it('adds the relationships namespace when the sheet has none, and refuses a second drawing', () => {
    expect(insertDrawingElement('<worksheet xmlns="x"><sheetData/></worksheet>', 'rId1')).toMatch(/^<worksheet xmlns:r="[^"]+" xmlns="x"><sheetData\/><drawing r:id="rId1"\/><\/worksheet>$/);
    expect(() => insertDrawingElement('<worksheet><drawing r:id="a"/></worksheet>', 'b')).toThrow();
  });
});

describe('addCharts', () => {
  it('adds the chart, drawing, relationships and content types, and the file still opens', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Data');
    ws.addRows([['A', 1], ['B', 2]]);
    const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
    const xml = lineChart({ title: 'T', categories: ['A', 'B'], categoriesRef: { sheet: 'Data', col: 1, firstRow: 1, lastRow: 2 }, series: [{ name: 'S', values: [1, 2], valuesRef: { sheet: 'Data', col: 2, firstRow: 1, lastRow: 2 } }] });
    const out = addCharts(bytes, [{ sheet: 'Data', xml, from: { col: 3, row: 1 }, to: { col: 9, row: 15 } }]);
    const files = unzipSync(out);
    expect(Object.keys(files)).toEqual(expect.arrayContaining(['xl/charts/chart1.xml', 'xl/drawings/drawing1.xml', 'xl/drawings/_rels/drawing1.xml.rels', 'xl/worksheets/_rels/sheet1.xml.rels']));
    const types = strFromU8(files['[Content_Types].xml']);
    expect(types).toContain('PartName="/xl/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"');
    expect(types).toContain('PartName="/xl/drawings/drawing1.xml"');
    expect(strFromU8(files['xl/worksheets/sheet1.xml'])).toMatch(/<drawing r:id="rId\d+"\/>/);
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(out as unknown as ArrayBuffer);
    expect(back.getWorksheet('Data')!.getCell('B2').value).toBe(2);
  });

  it('refuses a sheet that is not in the workbook', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('MIS');
    const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
    expect(() => addCharts(bytes, [{ sheet: 'Nope', xml: '<x/>', from: { col: 0, row: 0 }, to: { col: 1, row: 1 } }])).toThrow('No sheet named Nope.');
  });
});
