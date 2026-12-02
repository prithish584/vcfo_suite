import ExcelJS from 'exceljs';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { lineChart } from './charts';
import { addCharts, insertDrawingElement, noteLines, sizeNotes } from './inject';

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
    ws.addRows([
      ['A', 1],
      ['B', 2],
    ]);
    const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
    const xml = lineChart({
      title: 'T',
      categories: ['A', 'B'],
      categoriesRef: { sheet: 'Data', col: 1, firstRow: 1, lastRow: 2 },
      series: [{ name: 'S', values: [1, 2], valuesRef: { sheet: 'Data', col: 2, firstRow: 1, lastRow: 2 } }],
    });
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

const NOTE_STYLE = 'position:absolute; margin-left:105.3pt;margin-top:10.5pt;width:97.8pt;height:59.1pt;z-index:1;visibility:hidden';

describe('sizeNotes', () => {
  const shape = (id: number, anchor: string) =>
    `<v:shape id="_x0000_s${id}" type="#_x0000_t202" style="${NOTE_STYLE}" fillcolor="infoBackground [80]"><v:textbox style="mso-direction-alt:auto"/>` +
    `<x:ClientData ObjectType="Note"><x:MoveWithCells/><x:Anchor>${anchor}</x:Anchor><x:Row>4</x:Row><x:Column>2</x:Column></x:ClientData></v:shape>`;
  const px = () => 100;

  it('counts the lines a note wraps to', () => {
    expect(noteLines('Short.')).toBe(1);
    expect(noteLines('PAT = EBITDA + Other income − Depreciation and interest − Tax.')).toBe(2);
  });

  it('makes each box about 250 pixels wide and as tall as its own text, keeping the top-left corner', () => {
    const long = 'Staff cost = each person’s gross pay ÷ their hours in the month × their hours on this client, added up over everyone who worked on it.';
    const out = sizeNotes(`<xml>${shape(1025, '2, 6, 2, 14, 4, 2, 6, 16')}${shape(1026, '0, 6, 0, 14, 2, 2, 4, 16')}</xml>`, ['Short.', long], px);
    // 6 + 250 = 256 px: two whole 100-px columns and 56 px into the third. One line: 14 + 23 = 37 px → one row and 17 px.
    expect(out).toContain('<x:Anchor>2, 6, 2, 14, 4, 56, 3, 17</x:Anchor>');
    // Four lines: 14 + 68 = 82 px → four rows and 2 px.
    expect(out).toContain('<x:Anchor>0, 6, 0, 14, 2, 56, 4, 2</x:Anchor>');
    expect(out).toContain('width:187.5pt;height:17.3pt;');
  });

  it('reads an anchor whatever its spacing, and leaves one it does not understand', () => {
    expect(sizeNotes(shape(1025, '\n  10,6 ,  20,14,12,  2,24,16\n'), ['Short.'], px)).toContain('<x:Anchor>10, 6, 20, 14, 12, 56, 21, 17</x:Anchor>');
    expect(sizeNotes(shape(1025, '1, 2, 3'), ['Short.'], px)).toContain('<x:Anchor>1, 2, 3</x:Anchor>');
  });

  it('changes nothing else in the shape', () => {
    const out = sizeNotes(shape(1025, '2, 6, 2, 14, 4, 2, 6, 16'), ['Short.'], px);
    expect(out).toContain('style="position:absolute; margin-left:105.3pt;margin-top:10.5pt;width:187.5pt;height:17.3pt;z-index:1;visibility:hidden"');
    expect(out).toContain('<v:textbox style="mso-direction-alt:auto"/>');
    expect(out).toContain('<x:Row>4</x:Row><x:Column>2</x:Column>');
  });
});

describe('addCharts on a workbook with cell notes', () => {
  const NOTE = 'Revenue less direct cost, divided by revenue.';
  const withNote = async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Data');
    ws.addRows([
      ['A', 1],
      ['B', 2],
    ]);
    ws.getCell('B2').note = NOTE;
    return new Uint8Array(await wb.xlsx.writeBuffer());
  };
  const vmlOf = (files: Record<string, Uint8Array>) => {
    const part = Object.keys(files).find((k) => /^xl\/drawings\/vmlDrawing\d+\.vml$/.test(k));
    expect(part).toBeDefined();
    return strFromU8(files[part!]);
  };
  const expectGrown = (before: string, after: string) => {
    const nums = (vml: string) =>
      /<x:Anchor>([^<]*)<\/x:Anchor>/
        .exec(vml)![1]
        .split(',')
        .map((v) => Number(v.trim()));
    const [l, lf, t, tf] = nums(before);
    // The note's top-left corner stays; on default 64-px columns, 250 px reaches about four columns on.
    expect(nums(after).slice(0, 4)).toEqual([l, lf, t, tf]);
    expect(nums(after)[4]).toBe(l + 3);
    expect(before).toContain('width:97.8pt;height:59.1pt;');
    expect(after).toContain('width:187.5pt;height:28.5pt;z-index:1;visibility:hidden');
  };

  it('puts the drawing before the legacy drawing, enlarges the note, and the note reads back', async () => {
    const bytes = await withNote();
    const xml = lineChart({
      title: 'T',
      categories: ['A', 'B'],
      categoriesRef: { sheet: 'Data', col: 1, firstRow: 1, lastRow: 2 },
      series: [{ name: 'S', values: [1, 2], valuesRef: { sheet: 'Data', col: 2, firstRow: 1, lastRow: 2 } }],
    });
    const out = addCharts(bytes, [{ sheet: 'Data', xml, from: { col: 3, row: 1 }, to: { col: 9, row: 15 } }]);
    const files = unzipSync(out);
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']);
    expect(sheet).toMatch(/<legacyDrawing\b/);
    expect(sheet.indexOf('<drawing ')).toBeGreaterThan(-1);
    expect(sheet.indexOf('<drawing ')).toBeLessThan(sheet.indexOf('<legacyDrawing'));
    expectGrown(vmlOf(unzipSync(bytes)), vmlOf(files));
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(out as unknown as ArrayBuffer);
    const note = back.getWorksheet('Data')!.getCell('B2').note;
    expect(typeof note === 'string' ? note : (note.texts ?? []).map((r) => r.text).join('')).toBe(NOTE);
  });

  it('enlarges the notes when there are no charts and no pictures', async () => {
    const bytes = await withNote();
    const out = addCharts(bytes, []);
    expect(out).not.toBe(bytes);
    const files = unzipSync(out);
    expectGrown(vmlOf(unzipSync(bytes)), vmlOf(files));
    expect(strFromU8(files['[Content_Types].xml'])).toBe(strFromU8(unzipSync(bytes)['[Content_Types].xml']));
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(out as unknown as ArrayBuffer);
    expect(back.getWorksheet('Data')!.getCell('B2').note).toBeTruthy();
  });

  it('returns a workbook with no charts, pictures or notes as it came', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('Data').addRows([['A', 1]]);
    const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
    expect(addCharts(bytes, [])).toBe(bytes);
  });
});
