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
      series: [{ name: 'Running', values: [45.3, 32.6, 19.5], valuesRef: vals, points: [{ idx: 1, line: 'D92D43' }, { idx: 2, marker: '625BFF', hollow: true }] }],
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
    expect(barChart({ title: 'Top', dir: 'bar', categories: ['A'], categoriesRef: cats, series: [{ name: 'Cost', values: [3], valuesRef: vals }] })).toContain('<c:barDir val="bar"/>');
  });
});
