import { describe, expect, it } from 'vitest';
import { barChart, colLetter, doughnutChart, lineChart, rangeRef } from './charts';

const cats = { sheet: 'Data', col: 1, firstRow: 2, lastRow: 4 };
const vals = { sheet: 'Data', col: 2, firstRow: 2, lastRow: 4 };

describe('chart XML', () => {
  it('writes ranges with quoted sheet names and absolute cells', () => {
    expect(colLetter(1)).toBe('A');
    expect(colLetter(28)).toBe('AB');
    expect(rangeRef({ sheet: "Ravi's", col: 3, firstRow: 2, lastRow: 9 })).toBe("'Ravi''s'!$C$2:$C$9");
  });

  it('a line chart points at the cells, caches the values, and colours each segment and marker it is given', () => {
    const xml = lineChart({
      title: 'Revenue to profit',
      categories: ['Revenue', 'Direct', 'PAT'],
      categoriesRef: cats,
      series: [
        {
          name: 'Running',
          values: [45.3, 32.6, 19.5],
          valuesRef: vals,
          points: [
            { idx: 1, line: 'D92D43' },
            { idx: 2, marker: '625BFF', hollow: true },
          ],
        },
      ],
      numFmt: '0.0',
      dataLabels: true,
    });
    expect(xml).toContain('<c:f>&apos;Data&apos;!$A$2:$A$4</c:f>');
    expect(xml).toContain('<c:f>&apos;Data&apos;!$B$2:$B$4</c:f>');
    expect(xml).toContain('<c:pt idx="2"><c:v>19.5</c:v></c:pt>');
    expect(xml).toMatch(/<c:dPt><c:idx val="1"\/>.*?<a:srgbClr val="D92D43"\/>/);
    expect(xml).toMatch(/<c:dPt><c:idx val="2"\/><c:marker><c:symbol val="circle"\/><c:size val="8"\/><c:spPr><a:solidFill><a:srgbClr val="FFFFFF"\/>/);
    expect(xml).toContain('<c:showVal val="1"/>');
    // Escaped text never breaks the XML.
    expect(lineChart({ title: 'A & B', categories: ['<x>'], categoriesRef: cats, series: [{ name: 'n', values: [1], valuesRef: vals }] })).toContain('A &amp; B');
  });

  it('a doughnut shows shares and one colour per slice; a bar chart draws horizontal bars', () => {
    const d = doughnutChart({ title: 'By line', categories: ['TA', 'BSS'], categoriesRef: cats, series: [{ name: 'Revenue', values: [1, 2], valuesRef: vals }] });
    expect(d).toContain('<c:showPercent val="1"/>');
    expect(d.match(/<c:dPt>/g)).toHaveLength(2);
    expect(d).toContain('<c:legendPos val="b"/>');
    expect(d).toContain('<a:ln w="9525">');
    // On a card of its own the doughnut can keep its legend on the right and drop its outline.
    const card = doughnutChart({ title: 'By line', categories: ['TA'], categoriesRef: cats, series: [{ name: 'Revenue', values: [1], valuesRef: vals }], legendPos: 'r', frameless: true });
    expect(card).toContain('<c:legendPos val="r"/>');
    expect(card).toContain('<c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln><a:noFill/></a:ln></c:spPr>');
    expect(barChart({ title: 'Top', dir: 'bar', categories: ['A'], categoriesRef: cats, series: [{ name: 'Cost', values: [3], valuesRef: vals }] })).toContain('<c:barDir val="bar"/>');
  });

  it('takes a label format per point, a fill per bar, an axis format of its own and amount labels on a doughnut', () => {
    const bar = barChart({
      title: 'P&L',
      dir: 'col',
      categories: ['Revenue', 'PAT'],
      categoriesRef: cats,
      series: [{ name: 'Amount', values: [5, -2], valuesRef: vals, points: [{ idx: 1, fill: 'E11D47' }], labelNumFmts: [{ idx: 1, fmt: '#,##0.00' }] }],
      numFmt: '0.00',
      axisNumFmt: '#,##0',
      dataLabels: true,
    });
    expect(bar).toMatch(/<c:dPt><c:idx val="1"\/><c:invertIfNegative val="0"\/><c:bubble3D val="0"\/><c:spPr><a:solidFill><a:srgbClr val="E11D47"\/>/);
    expect(bar).toMatch(/<c:dLbls><c:dLbl><c:idx val="1"\/><c:numFmt formatCode="#,##0.00" sourceLinked="0"\/>/);
    expect(bar).toMatch(/<c:valAx>.*<c:numFmt formatCode="#,##0" sourceLinked="0"\/>/);
    const d = doughnutChart({ title: 'By line', categories: ['TA'], categoriesRef: cats, series: [{ name: 'Revenue', values: [1], valuesRef: vals }], numFmt: '0.00', valueLabels: true });
    expect(d).toContain('<c:showVal val="1"/>');
    expect(d).toContain('<c:showPercent val="0"/>');
  });
});
