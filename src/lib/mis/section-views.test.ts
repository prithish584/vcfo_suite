import { describe, expect, it } from 'vitest';
import type { MisSnapshot, Statement } from './model';
import { clientView, compactTable, lineView, orgView, sectionModel, sectionViews, withChartKind, ytdNote, type SectionModel } from './section-views';
import { chartKindFor, chartKindsFor, DEFAULT_VIEWS, exportQuery, parseCharts, parseViews, viewsParam } from './views';
import type { MisYtd } from './ytd';

/**
 * The twelve section views, on the demo figures of the seniors' reference layout (Demo Northwind
 * Advisory, Nov-26) with its five arithmetic slips corrected. Every money table must add up to its
 * total exactly.
 */

const lines = [
  { serviceLineId: 'bss', code: 'BSS', name: 'Business Support Services', revenue: 1770966, ebitda: 1203716 },
  { serviceLineId: 'ta', code: 'TA', name: 'Talent Acquisition', revenue: 1466783, ebitda: 775655 },
  { serviceLineId: 're', code: 'RE', name: 'Real Estate', revenue: 674253, ebitda: 372324 },
  { serviceLineId: 'con', code: 'CON', name: 'Consulting', revenue: 1376342, ebitda: 798112 },
].map((l) => ({ ...l, direct: l.revenue - l.ebitda, directOverheads: 0, allocatedOverheads: 0, ebitdaPct: l.ebitda / l.revenue }));

const statement: Statement = {
  revenue: 5288344,
  direct: 1494436,
  grossContribution: 5288344 - 1494436,
  directOverheads: 644101,
  corporateOverheads: 0,
  unallocatedOverheads: 0,
  ebitda: 3149807,
  ebitdaPct: 3149807 / 5288344,
  otherIncome: 28668,
  depreciation: 40000,
  interest: 19399,
  pbt: 3119076,
  tax: 779769,
  pat: 2339307,
  cashClosing: 21838225,
  heads: [
    { headId: 'sal', name: 'Staff salaries', type: 'direct', serviceLineId: null, amount: 994658.05 },
    { headId: 'sub', name: 'Subcontractors', type: 'direct', serviceLineId: null, amount: 499777.95 },
    { headId: 'rent', name: 'Rent', type: 'overhead', serviceLineId: null, amount: 400000 },
    { headId: 'adm', name: 'Admin', type: 'overhead', serviceLineId: null, amount: 244101 },
  ],
  lines,
  unmapped: [],
};

const clients = [
  { customer: 'Acme Retail', revenue: 1586503, hours: 576, cost: 322981.84 },
  { customer: 'Initech Labs', revenue: 1428000, hours: 396, cost: 283780.94 },
  { customer: 'Globex Pharma', revenue: 1264218, hours: 361, cost: 211814.72 },
  { customer: 'Umbrella Logistics', revenue: 1009623, hours: 245, cost: 176080.55 },
].map((c) => ({ ...c, margin: c.revenue - c.cost }));

const ytdClients = [
  { customer: 'Acme Retail', revenue: 12450000, hours: 4600, cost: 2584912.31 },
  { customer: 'Initech Labs', revenue: 11120000, hours: 3200, cost: 2266248.48 },
  { customer: 'Globex Pharma', revenue: 9930000, hours: 2900, cost: 1693457.2 },
  { customer: 'Umbrella Logistics', revenue: 7876921, hours: 1950, cost: 1408317.96 },
].map((c) => ({ ...c, margin: c.revenue - c.cost }));

const ytdLines = [
  { id: 'bss', revenue: 14168522, ebitda: 9506321 },
  { id: 'ta', revenue: 11634098, ebitda: 6152480 },
  { id: 're', revenue: 5391742, ebitda: 2957803 },
  { id: 'con', revenue: 10182559, ebitda: 5799902 },
].map((y) => {
  const l = lines.find((x) => x.serviceLineId === y.id)!;
  return { ...l, revenue: y.revenue, ebitda: y.ebitda, direct: y.revenue - y.ebitda, ebitdaPct: y.ebitda / y.revenue };
});

const ytd: MisYtd = {
  from: '2026-04',
  to: '2026-11',
  months: ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'],
  missing: [],
  pnl: { revenue: 41376921, direct: 11862773, overheads: 5097642, ebitda: 24416506, otherIncome: 231943, depInt: 478452, tax: 6257321, pat: 17912676 },
  ebitdaPct: 24416506 / 41376921,
  unallocatedOverheads: 0,
  heads: [
    { headId: 'sal', name: 'Staff salaries', type: 'direct', serviceLineId: null, amount: 7952935.95 },
    { headId: 'sub', name: 'Subcontractors', type: 'direct', serviceLineId: null, amount: 3909837.05 },
    { headId: 'rent', name: 'Rent', type: 'overhead', serviceLineId: null, amount: 3200000 },
    { headId: 'adm', name: 'Admin', type: 'overhead', serviceLineId: null, amount: 1897642 },
  ],
  lines: ytdLines,
  clients: ytdClients,
  hasClientRevenue: true,
};

const snap = {
  orgName: 'Demo Northwind Advisory',
  month: '2026-11',
  periodText: null,
  currency: 'INR',
  serviceLines: lines.map((l, i) => ({ id: l.serviceLineId, code: l.code, name: l.name, kind: 'line', sort: i })),
  statement,
  kpis: { revenue: 5288344, ebitda: 3149807, ebitdaPct: statement.ebitdaPct, pat: 2339307, cashClosing: 21838225, previous: null },
  salary: null,
  checks: [],
  notes: [],
  clients: { source: 'tally', revenue: 5288344, rows: clients },
  ytd,
} as MisSnapshot;

const num = (m: SectionModel, label: string, col: number): number | null => {
  const row = m.rows.find((r) => r.cells[0].value === label);
  if (!row) throw new Error(`No row ${label}`);
  const v = row.cells[col].value;
  return typeof v === 'number' ? v : null;
};

/** Every money column of a table adds up to its total row, to the paisa. */
function expectAddsUp(m: SectionModel) {
  const total = m.rows.find((r) => r.kind === 'total')!;
  expect(total).toBeTruthy();
  const parts = m.rows.filter((r) => r.kind !== 'total' && r.kind !== 'subtotal');
  total.cells.forEach((c, i) => {
    if (c.format !== 'money' || c.value === null) return;
    const sum = parts.reduce((t, r) => t + (typeof r.cells[i].value === 'number' ? (r.cells[i].value as number) : 0), 0);
    expect(Math.round(sum * 100)).toBe(Math.round((c.value as number) * 100));
  });
}

describe('organisation level', () => {
  it('P&L composition: the month and YTD down to PAT, with the corrected YTD PAT', () => {
    const m = orgView(snap, 'composition');
    expect(m.head).toEqual(['Particulars', 'Nov-26', 'YTD Apr–Nov']);
    expect(num(m, 'EBITDA', 1)).toBe(3149807);
    expect(num(m, 'PAT', 1)).toBe(2339307);
    expect(num(m, 'PAT', 2)).toBe(17912676);
    expect(num(m, 'Depreciation + Interest', 1)).toBe(59399);
    expect(m.chart).toMatchObject({ kind: 'donut', centre: 5288344 });
    const shares = (m.chart as { items: Array<{ value: number }> }).items.map((i) => Math.round((i.value / 5288344) * 1000) / 10);
    expect(shares).toEqual([28.3, 12.2, 59.6]);
  });

  it('cost structure lists every cost head and adds up to direct costs plus overheads', () => {
    const m = orgView(snap, 'cost');
    expect(m.rows.at(-1)!.cells[2].value).toBe(2138537);
    expect(m.rows.at(-1)!.cells[4].value).toBe(11862773 + 5097642);
    expectAddsUp(m);
  });

  it('profit contribution walks revenue to PAT for the month and the year', () => {
    const m = orgView(snap, 'contribution');
    expect(m.chart.kind).toBe('line');
    expect(m.rows.map((r) => r.cells[0].value)).toEqual(['Revenue', 'Direct', 'Overheads', 'EBITDA', 'Other income', 'Dep + Int', 'Tax', 'PAT']);
    expect(num(m, 'Direct', 1)).toBe(-1494436);
    expect(num(m, 'PAT', 2)).toBe(17912676);
  });

  it('monthly vs YTD compares the month with the average month of the year', () => {
    const m = orgView(snap, 'mvy');
    expect(num(m, 'Revenue', 2)).toBeCloseTo(41376921 / 8, 6);
    expect(num(m, 'PAT', 3)).toBe(17912676);
    expect(m.chart).toMatchObject({ kind: 'pair', aLabel: 'Nov-26', bLabel: 'YTD monthly average' });
  });
});

describe('client level', () => {
  it('cost by client matches the reference table and its corrected YTD total', () => {
    const m = clientView(snap, 'cost');
    expect(m.rows.at(-1)!.cells.map((c) => c.value)).toEqual(['Total', 1578, 994658.05, 7952935.95]);
    expectAddsUp(m);
  });

  it('revenue by client adds up to the firm’s revenue', () => {
    const m = clientView(snap, 'revenue');
    expectAddsUp(m);
    expect(m.rows.at(-1)!.cells[1].value).toBe(5288344);
    expect(m.rows.some((r) => r.cells[0].value === 'Revenue not in the sales file')).toBe(false);
  });

  it('EBITDA by client is revenue less staff cost, and the column adds up to the firm’s EBITDA (option B)', () => {
    const m = clientView(snap, 'ebitda');
    expect(num(m, 'Acme Retail', 3)).toBeCloseTo(1263521.16, 2);
    expect(num(m, 'Costs and overheads not charged to clients', 3)).toBeCloseTo(-1143878.95, 2);
    expect(num(m, 'Total = firm EBITDA', 3)).toBe(3149807);
    expect(num(m, 'Total = firm EBITDA', 4)).toBe(24416506);
    expectAddsUp(m);
  });

  it('a sales file that misses some revenue gets its own row, so the total still matches', () => {
    const short = { ...snap, clients: { source: 'tally', revenue: 5000000, rows: clients.map((c, i) => (i === 0 ? { ...c, revenue: c.revenue - 288344 } : c)) } } as MisSnapshot;
    const m = clientView(short, 'ebitda');
    expect(num(m, 'Revenue not in the sales file', 1)).toBe(288344);
    expectAddsUp(m);
    expectAddsUp(clientView(short, 'revenue'));
  });

  it('client profitability is client EBITDA over client revenue; the firm row is after all costs', () => {
    const m = clientView(snap, 'pct');
    expect(num(m, 'Acme Retail', 1)).toBeCloseTo((1586503 - 322981.84) / 1586503, 10);
    expect(num(m, 'Firm (after all costs)', 2)).toBeCloseTo(24416506 / 41376921, 10);
  });

  it('without a sales file only Cost by Client can be drawn; the others say what to upload', () => {
    const noSales = { ...snap, clients: { source: null, revenue: null, rows: clients.map((c) => ({ ...c, revenue: null, margin: null })) } } as MisSnapshot;
    expect(clientView(noSales, 'cost').empty).toBeNull();
    for (const v of ['revenue', 'ebitda', 'pct'] as const) expect(clientView(noSales, v).empty).toMatch(/sales file/);
  });
});

describe('service line level', () => {
  it('revenue by service line matches the reference, with the corrected YTD margins', () => {
    const m = lineView(snap, 'revenue');
    expect(m.rows.map((r) => r.cells[0].value)).toEqual(['Business Support Services', 'Talent Acquisition', 'Real Estate', 'Consulting', 'Total']);
    expect(num(m, 'Business Support Services', 3)).toBeCloseTo(0.6797, 4);
    expect(num(m, 'Business Support Services', 6)).toBeCloseTo(0.671, 3);
    expect(num(m, 'Real Estate', 6)).toBeCloseTo(0.5486, 4);
    expect(num(m, 'Total', 6)).toBeCloseTo(0.5901, 4);
    expectAddsUp(m);
  });

  it('EBITDA and cost by service line add up, with corporate OH no line took in its own row', () => {
    const withPool = {
      ...snap,
      statement: { ...statement, corporateOverheads: 100000, unallocatedOverheads: 100000, ebitda: statement.ebitda - 100000 },
    } as MisSnapshot;
    for (const v of ['ebitda', 'cost'] as const) {
      const m = lineView(withPool, v);
      expect(m.rows.some((r) => r.kind === 'rest')).toBe(true);
      expectAddsUp(m);
    }
    expectAddsUp(lineView(snap, 'ebitda'));
    expectAddsUp(lineView(snap, 'cost'));
  });
});

describe('YTD and views', () => {
  it('a version published before YTD existed shows dashes in the YTD columns and says why', () => {
    const old = { ...snap, ytd: undefined } as MisSnapshot;
    const m = orgView(old, 'composition');
    expect(num(m, 'PAT', 2)).toBeNull();
    expect(m.note).toBe('YTD is not available for this version.');
  });

  it('names the months YTD leaves out', () => {
    expect(ytdNote({ ...ytd, missing: ['2026-06', '2026-07'] })).toBe('YTD excludes Jun-26, Jul-26: no figures uploaded yet.');
    expect(ytdNote(ytd)).toBeNull();
  });

  it('draws every section in the chosen view and keeps old saved choices on the defaults', () => {
    expect(sectionViews(snap, { org: 'cost', clients: 'ebitda', lines: 'pct' }).map((m) => m.viewLabel)).toEqual(['Cost Structure', 'EBITDA by Client', 'Profitability %']);
    expect(parseViews('org:line,clients:bar,lines:donut')).toEqual(DEFAULT_VIEWS);
    expect(parseViews('org:mvy,clients:pct,lines:cost')).toEqual({ org: 'mvy', clients: 'pct', lines: 'cost' });
    expect(parseViews(viewsParam({ org: 'contribution', clients: 'revenue', lines: 'ebitda' }))).toEqual({ org: 'contribution', clients: 'revenue', lines: 'ebitda' });
  });

  it('draws a view as another chart type without touching its table, keeping colours by tone', () => {
    const m = orgView(snap, 'composition');
    const bar = withChartKind(m, 'bar');
    expect(bar.chart).toMatchObject({ kind: 'bar', format: 'money' });
    expect((bar.chart as { items: Array<{ tone?: number }> }).items.map((i) => i.tone)).toEqual([3, 1, 0]);
    expect(bar.rows).toBe(m.rows);
    expect(withChartKind(m, 'line').chart).toMatchObject({ kind: 'line', plain: true });
    expect(withChartKind(lineView(snap, 'pct'), 'line').chart).toMatchObject({ kind: 'line', format: 'pct' });
  });

  it('offers only the chart types that suit a view, and falls back to its natural one', () => {
    expect(chartKindsFor('org', 'mvy')).toEqual(['bar']);
    expect(chartKindsFor('clients', 'pct')).toEqual(['bar', 'line']);
    expect(chartKindFor('lines', 'pct', 'donut')).toBe('bar');
    expect(chartKindFor('clients', 'cost', 'line')).toBe('line');
    expect(sectionModel(snap, 'org', 'mvy', 'donut').chart.kind).toBe('pair');
    expect(sectionViews(snap, DEFAULT_VIEWS, { clients: 'bar' }).map((m) => m.chartKind)).toEqual(['donut', 'bar', 'donut']);
  });

  it('carries the views and chart types to the export route', () => {
    expect(parseCharts('org:bar,clients:pie,lines:line')).toEqual({ org: 'bar', lines: 'line' });
    expect(exportQuery(DEFAULT_VIEWS, { org: 'bar' })).toBe('views=org%3Acomposition%2Cclients%3Acost%2Clines%3Arevenue&charts=org%3Abar');
    expect(exportQuery(DEFAULT_VIEWS, {})).toBe('views=org%3Acomposition%2Cclients%3Acost%2Clines%3Arevenue');
  });
});

describe('the dashboard table (compactTable)', () => {
  it('keeps at most five plain rows in order, subtotals and totals in place, and no rest rows', () => {
    const p = compactTable(orgView(snap, 'composition'));
    expect(p.rows.map((r) => r.cells[0].value)).toEqual(['Revenue', 'Direct costs', 'Overheads', 'EBITDA', 'Other income', 'Depreciation + Interest', 'PAT']);
    expect(p.cut).toBe(true);
    const l = compactTable(lineView({ ...snap, statement: { ...statement, revenue: statement.revenue + 1000 } } as MisSnapshot, 'ebitda'));
    expect(l.rows.map((r) => r.kind ?? 'plain')).toEqual(['plain', 'plain', 'plain', 'plain', 'total']);
    expect(l.cut).toBe(true);
  });

  it('shows only the view’s main columns, and the whole table when nothing is left out', () => {
    const cost = compactTable(orgView(snap, 'cost'));
    expect(cost.head).toEqual(['Cost head', 'Nov-26', 'YTD Apr–Nov']);
    expect(cost.rows.at(-1)!.cells.map((c) => c.value)).toEqual(['Total costs', 2138537, 11862773 + 5097642]);
    expect(cost.cut).toBe(true);
    expect(compactTable(lineView(snap, 'revenue')).head).toEqual(['Service line', 'Revenue', 'EBITDA', 'Margin']);
    expect(compactTable(clientView(snap, 'ebitda')).head).toEqual(['Client', 'EBITDA Nov-26', 'EBITDA YTD Apr–Nov']);
    const pct = compactTable(lineView(snap, 'pct'));
    expect(pct.head).toEqual(['Service line', 'Margin Nov-26', 'Margin YTD Apr–Nov']);
    expect(pct.cut).toBe(false);
  });
});
