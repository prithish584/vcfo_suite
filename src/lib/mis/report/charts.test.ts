import { describe, expect, it } from 'vitest';
import { barChart, colLetter, doughnutChart, lineChart, rangeRef, smallSlices, SWITCH_TYPES, switchCharts, tint, type SwitchSpec, type SwitchType } from './charts';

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

  describe('switchCharts', () => {
    /** Helper ranges for one chart: per type, its labels in one column and each series' values in the next ones. */
    const block = (col: number) => ({ sheet: 'Data', col, firstRow: 3, lastRow: 5 });
    const perType = (offset: number) => Object.fromEntries(SWITCH_TYPES.map((t, i) => [t, block(20 + i * 3 + offset)])) as Record<SwitchType, ReturnType<typeof block>>;
    const spec = (over: Partial<SwitchSpec> = {}): SwitchSpec => ({
      chosen: 'Column',
      categoriesRef: perType(0),
      categories: ['Direct costs', 'Overheads', 'EBITDA'],
      values: [[1494436, 644101, -3149807]],
      series: [{ name: 'Nov-26', valuesRef: perType(1) }],
      pointColors: ['18A57F', '2F6FEB', '8B5CF6'],
      numFmt: '#,##0.00',
      ...over,
    });

    it('stacks one transparent layer per type, in the dropdown’s order, with no title, legend, value axis or gridlines', () => {
      const layers = switchCharts(spec());
      expect(layers.map((l) => l.types)).toEqual(SWITCH_TYPES.map((t) => [t]));
      expect(layers.map((l) => l.round)).toEqual([true, true, false, false, false, false]);
      for (const { xml } of layers) {
        // No fill and no border on the chart or its plot area, so the layer under it shows through.
        expect(xml.match(/<c:spPr><a:noFill\/><a:ln><a:noFill\/><\/a:ln><\/c:spPr><\/c:plotArea>/g)).toHaveLength(1);
        expect(xml).toContain('</c:chart><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>');
        expect(xml).toContain('<c:autoTitleDeleted val="1"/>');
        expect(xml).not.toContain('<c:title>');
        expect(xml).not.toContain('<c:legend>');
        expect(xml).not.toContain('<c:majorGridlines>');
        // #N/A draws nothing: Excel 365's "show #N/A as an empty cell", and gaps, or spans for a layer that
        // draws a line (LibreOffice draws an all-#N/A line as zeros when blanks are gaps).
        expect(xml).toContain(/<c:lineChart>/.test(xml) ? '<c:dispBlanksAs val="span"/>' : '<c:dispBlanksAs val="gap"/>');
        expect(xml).toContain('<c16r3:dispNaAsBlank val="1"/>');
        if (!/<c:(doughnut|pie)Chart>/.test(xml)) expect(xml).toMatch(/<c:valAx><c:axId val="\d+"\/><c:scaling><c:orientation val="minMax"\/><\/c:scaling><c:delete val="1"\/>/);
      }
    });

    it('plots each layer from its own helper ranges, and caches figures only in the picked layer', () => {
      const layers = switchCharts(spec());
      SWITCH_TYPES.forEach((t, i) => {
        const xml = layers[i].xml;
        expect(xml).toContain(`<c:cat><c:strRef><c:f>${rangeRef(spec().categoriesRef[t]).replace(/'/g, '&apos;')}</c:f>`);
        expect(xml).toContain(`<c:val><c:numRef><c:f>${rangeRef(spec().series[0].valuesRef[t]).replace(/'/g, '&apos;')}</c:f>`);
        const cached = xml.includes('<c:v>644101</c:v>');
        expect(cached).toBe(t === 'Column');
      });
      // The picked layer caches its labels; the others cache blanks.
      expect(layers[3].xml).toContain('<c:v>Overheads</c:v>');
      expect(layers[2].xml).not.toContain('<c:v>Overheads</c:v>');
    });

    it('draws Bar top-down when asked, Column upright, and labels both in the given format with a colour per point', () => {
      const [, , bar, column] = switchCharts(spec({ topDown: true }));
      expect(bar.xml).toContain('<c:barDir val="bar"/>');
      expect(bar.xml).toContain('<c:orientation val="maxMin"/>');
      expect(column.xml).toContain('<c:barDir val="col"/>');
      expect(column.xml).not.toContain('<c:orientation val="maxMin"/>');
      for (const x of [bar.xml, column.xml]) {
        expect(x).toContain('<c:numFmt formatCode="#,##0.00" sourceLinked="0"/>');
        expect(x).toContain('<c:showVal val="1"/>');
        expect(x).toMatch(/<c:dPt><c:idx val="2"\/><c:invertIfNegative val="0"\/><c:bubble3D val="0"\/><c:spPr><a:solidFill><a:srgbClr val="8B5CF6"\/>/);
      }
    });

    it('draws a ring per series on the Donut (no labels on two rings) and only the first series on the Pie, labelled with its share', () => {
      const two = spec({
        chosen: 'Donut',
        values: [
          [5288344, 3149807, 2339307],
          [4751751, 2715110, 2015348],
        ],
        series: [
          { name: 'Nov-26', valuesRef: perType(1) },
          { name: 'YTD avg', valuesRef: perType(2) },
        ],
      });
      const [donut, pie] = switchCharts(two);
      expect(donut.xml.match(/<c:ser>/g)).toHaveLength(2);
      expect(donut.xml).toContain('<c:holeSize val="40"/>');
      // The outer ring takes lighter tints of the same colours, so the rings tell apart.
      expect(donut.xml).toContain('<a:srgbClr val="18A57F"/>');
      expect(donut.xml).toContain(`<a:srgbClr val="${tint('18A57F', 0.45)}"/>`);
      expect(tint('18A57F', 0.45)).toBe('80CEB9');
      // Two rings of labels cannot be read: the legend beside the chart says which ring is which.
      expect(donut.xml).not.toContain('<c:dLbls>');
      expect(pie.xml).toContain('<c:pieChart>');
      expect(pie.xml.match(/<c:ser>/g)).toHaveLength(1);
      // A slice shows only its share; the names are in the legend beside the chart.
      expect(pie.xml).toContain('<c:showCatName val="0"/>');
      expect(pie.xml).toContain('<c:showPercent val="1"/>');
      expect(pie.xml).toContain('<c:numFmt formatCode="0.0%" sourceLinked="0"/>');
      expect(pie.xml).not.toContain('<c:separator>');
      expect(pie.xml).toContain('<c:dLblPos val="bestFit"/>');
      // A single ring is labelled like the pie, with no position of its own.
      const [ring] = switchCharts(spec({ chosen: 'Donut' }));
      expect(ring.xml).toContain('<c:showPercent val="1"/>');
      expect(ring.xml).not.toContain('<c:dLblPos');
    });

    it('never wraps a label, sits a negative bar’s label at its base, and labels a second series under its points', () => {
      const layers = switchCharts(spec({ labelsFromCells: true, negativePoints: [[2]] }));
      for (const { xml } of layers) {
        const labels = [...xml.matchAll(/<c:dLbls>[\s\S]*?<\/c:dLbls>/g)].map((m) => m[0]);
        for (const l of labels) expect(l).toContain('<a:bodyPr wrap="none"/>');
      }
      const [, , bar, column] = layers;
      for (const x of [bar.xml, column.xml]) {
        expect(x).toContain('<c:dLbl><c:idx val="2"/><c:numFmt formatCode="#,##0.00" sourceLinked="1"/>');
        expect(x).toMatch(/<c:dLbl><c:idx val="2"\/>.*?<c:dLblPos val="inBase"\/>.*?<\/c:dLbl>/);
        expect(x).toContain('<c:dLblPos val="outEnd"/>');
      }
      const pair = switchCharts(
        spec({
          series: [
            { name: 'Nov-26', valuesRef: perType(1) },
            { name: 'YTD avg', valuesRef: perType(2) },
          ],
        }),
      );
      for (const { xml } of [pair[4], pair[5]]) {
        const pos = [...xml.matchAll(/<c:ser>[\s\S]*?<\/c:ser>/g)].map((m) => /<c:dLblPos val="(\w+)"\/>/.exec(m[0])?.[1]).filter(Boolean);
        expect(pos.slice(-2)).toEqual(['t', 'b']);
      }
    });

    it('gives Donut and Pie their own labels and colours when they read points of their own', () => {
      const own = spec({ chosen: 'Pie', roundCategories: ['Direct costs', 'Overheads', 'Tax', 'PAT'], roundPointColors: ['111111', '222222', '333333', '444444'], values: [[1, 2, 3, 4]] });
      const [donut, pie, bar] = switchCharts(own);
      expect(pie.xml).toContain('<c:v>PAT</c:v>');
      expect(pie.xml).toContain('<c:ptCount val="4"/>');
      expect(pie.xml).toContain('<a:srgbClr val="444444"/>');
      expect(donut.xml).toContain('<c:ptCount val="4"/>');
      // The other layers keep the chart's own three points.
      expect(bar.xml).toContain('<c:ptCount val="3"/>');
      expect(bar.xml).not.toContain('444444');
    });

    it('labels margin slices with their own value, and lays the Area’s labels on an invisible line', () => {
      const [donut, , , , line, area] = switchCharts(spec({ chosen: 'Area', numFmt: '0.00"%"', valueLabelsOnSlices: true }));
      expect(donut.xml).toContain('<c:showVal val="1"/>');
      expect(donut.xml).toContain('<c:showPercent val="0"/>');
      expect(donut.xml).toContain('<c:numFmt formatCode="0.00&quot;%&quot;" sourceLinked="0"/>');
      expect(line.xml).toContain('<c:lineChart>');
      // The area series has no labels; a line with no stroke and no markers carries them above it.
      expect(area.xml).toMatch(/<c:areaChart>.*<\/c:areaChart><c:lineChart>/);
      expect(area.xml.slice(area.xml.indexOf('<c:areaChart>'), area.xml.indexOf('</c:areaChart>'))).not.toContain('<c:dLbls>');
      expect(area.xml).toMatch(/<c:lineChart>.*<c:spPr><a:ln><a:noFill\/><\/a:ln><\/c:spPr><c:marker><c:symbol val="none"\/><\/c:marker><c:dLbls>.*<c:dLblPos val="t"\/>/);
      expect(area.xml).toContain('<c:v>644101</c:v>');
    });

    it('spans the blanks of the Line layer and of the Area’s label line, so LibreOffice draws no row of zeros when they are not picked', () => {
      const layers = switchCharts(spec({ chosen: 'Bar' }));
      const blanks = layers.map((l) => /<c:dispBlanksAs val="(\w+)"\/>/.exec(l.xml)![1]);
      expect(blanks).toEqual(['gap', 'gap', 'gap', 'gap', 'span', 'span']);
      // The unpicked Line layer caches no figures at all, so nothing is drawn before a recalculation either.
      expect(layers[4].xml).toMatch(/<c:numCache><c:formatCode>[^<]*<\/c:formatCode><c:ptCount val="3"\/><\/c:numCache>/);
      // A chart that is not a layer keeps its gaps.
      expect(lineChart({ title: 'Plain', categories: ['A'], categoriesRef: cats, series: [{ name: 'n', values: [1], valuesRef: vals }] })).toContain('<c:dispBlanksAs val="gap"/>');
    });

    it('lets every value label take its own cell’s number format when `labelsFromCells` is set', () => {
      const layers = switchCharts(spec({ labelsFromCells: true, valueLabelsOnSlices: true }));
      for (const { xml } of layers) {
        expect(xml).toContain('<c:numFmt formatCode="#,##0.00" sourceLinked="1"/>');
        expect(xml).not.toMatch(/<c:dLbls><c:numFmt formatCode="[^"]*" sourceLinked="0"\/>/);
      }
      // Share labels on slices stay a share.
      const [donut] = switchCharts(spec({ labelsFromCells: true }));
      expect(donut.xml).toContain('<c:numFmt formatCode="0.0%" sourceLinked="0"/>');
    });

    it('leaves the label off a slice under 5% of the slices drawn, whichever type is picked, and keeps every bar’s', () => {
      // 4% of the slices drawn (EBITDA is below zero and not drawn, so it has no label either).
      expect(smallSlices([96, 4, -10])).toEqual([1, 2]);
      expect(smallSlices([95, 5])).toEqual([]);
      expect(smallSlices([null, 0, 3])).toEqual([0, 1]);
      const values = [[960000, 40000, -3149807]];
      for (const chosen of ['Donut', 'Bar'] as const) {
        const [donut, pie, bar] = switchCharts(spec({ chosen, values, sliceValues: values[0] }));
        for (const xml of [donut.xml, pie.xml]) {
          expect(xml).toContain('<c:dLbls><c:dLbl><c:idx val="1"/><c:delete val="1"/></c:dLbl><c:dLbl><c:idx val="2"/><c:delete val="1"/></c:dLbl><c:numFmt');
          expect(xml).not.toContain('<c:idx val="0"/><c:delete');
        }
        expect(bar.xml).not.toContain('<c:delete val="1"/></c:dLbl>');
      }
      // A slice labelled with its own value (a margin) drops its own format for the deletion.
      const [margin] = switchCharts(spec({ chosen: 'Donut', values, sliceValues: values[0], valueLabelsOnSlices: true }));
      expect(margin.xml.match(/<c:dLbl>/g)).toHaveLength(2);
      // Two rings carry no labels at all, so nothing is deleted.
      const two = switchCharts(spec({ chosen: 'Donut', values: [values[0], values[0]], sliceValues: values[0], series: [spec().series[0], { name: 'YTD avg', valuesRef: perType(2) }] }))[0];
      expect(two.xml).not.toContain('<c:delete val="1"/></c:dLbl>');
    });

    it('gives a banded point’s label the text colour of its fill: white on navy, orange and red, dark ink on grey', () => {
      // Performance bands (owner, 10 Dec 2026): Good navy, Average orange, Bad red; the dark ink is the chart's own.
      const banded = spec({ chosen: 'Donut', values: [[500, 300, 200]], pointColors: ['0B2A5B', 'F58220', 'B8BFCC'], pointTextColors: ['FFFFFF', 'FFFFFF', '1D2433'] });
      const [donut, pie, bar] = switchCharts(banded);
      const labelColour = (xml: string, idx: number) => new RegExp(`<c:dLbl><c:idx val="${idx}"/>.*?<a:srgbClr val="([0-9A-F]{6})"/>`).exec(xml)?.[1];
      for (const xml of [donut.xml, pie.xml]) {
        expect(xml).toContain('<c:dPt><c:idx val="0"/><c:bubble3D val="0"/><c:spPr><a:solidFill><a:srgbClr val="0B2A5B"/>');
        expect([0, 1, 2].map((i) => labelColour(xml, i))).toEqual(['FFFFFF', 'FFFFFF', '1D2433']);
      }
      // A pie's coloured labels stay inside their slices, so white text never lands on the page.
      expect(pie.xml).toContain('<c:dLblPos val="inEnd"/>');
      expect(donut.xml).not.toContain('<c:dLblPos');
      // Bars label their points outside the bar, in the dark ink; a negative bar's label sits inside it in the bar's text colour.
      expect(bar.xml).not.toContain('<c:dLbl>');
      const [, , loss] = switchCharts({ ...banded, chosen: 'Bar', values: [[500, -300, 200]], negativePoints: [[1]] });
      expect(labelColour(loss.xml, 1)).toBe('FFFFFF');
      // Without text colours a chart is drawn exactly as before.
      expect(switchCharts(spec({ chosen: 'Donut' }))[0].xml).not.toContain('<c:dLbl>');
    });
  });
});
