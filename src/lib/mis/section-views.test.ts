import { describe, expect, it } from 'vitest';
import type { MisSnapshot, Statement } from './model';
import { resolveCalc, type CalcContext } from './report/calc';
import { clientHealth, clientView, compactTable, DONUT_NAMED, rangeSlices, shareSlices, lineView, orgView, sectionModel, sectionView, sectionViews, withChartKind, withoutCycles, ytdNote, type SectionModel } from './section-views';
import { chartKindFor, chartKindsFor, DEFAULT_VIEWS, exportQuery, parseCharts, parseViews, VIEW_OPTIONS, viewsParam, visibleViewOptions, visibleViews } from './views';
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
    // The clients' staff cost, then other overheads, then the firm's total cost: the same total as the other sections.
    expect(m.rows.find((r) => r.kind === 'subtotal')!.cells.map((c) => c.value)).toEqual(['Staff cost charged to clients', 1578, 994658.05, 7952935.95]);
    expect(m.rows.at(-1)!.cells.map((c) => c.value)).toEqual(['Total cost', 1578, 2138537, 11862773 + 5097642]);
    expect(m.rows.at(-1)!.cells[2].value).toBe(orgView(snap, 'cost').rows.at(-1)!.cells[2].value);
    expect(m.rows.find((r) => r.kind === 'rest')!.cells[0].value).toBe('Other overheads (not related to any specific client)');
  });

  it('revenue by client adds up to the firm’s revenue', () => {
    const m = clientView(snap, 'revenue');
    expectAddsUp(m);
    expect(m.rows.at(-1)!.cells[1].value).toBe(5288344);
    expect(m.rows.some((r) => r.cells[0].value === 'Revenue not in the sales file')).toBe(false);
  });

  it('EBITDA by client is revenue less staff cost less its share of other overheads, allocated by revenue', () => {
    const m = clientView(snap, 'ebitda');
    expect(m.head[3]).toBe('Other overheads (allocated by revenue)');
    // Other overheads: everything that is not staff cost charged to a client, here 11,43,878.95.
    const pool = num(m, 'Total = firm EBITDA', 3)!;
    expect(pool).toBeCloseTo(1143878.95, 2);
    // Acme Retail's share follows its share of client revenue (15,86,503 of 52,88,344).
    const share = (pool * 1586503) / 5288344;
    expect(num(m, 'Acme Retail', 3)).toBeCloseTo(share, 2);
    expect(num(m, 'Acme Retail', 4)).toBeCloseTo(322981.84 + share, 2);
    expect(num(m, 'Acme Retail', 5)).toBeCloseTo(1263521.16 - share, 2);
    // Total cost is the firm's total cost, the same as the Organisation and Service line sections.
    expect(num(m, 'Total = firm EBITDA', 4)).toBe(2138537);
    expect(num(m, 'Total = firm EBITDA', 5)).toBe(3149807);
    expect(num(m, 'Total = firm EBITDA', 6)).toBe(24416506);
    // No separate "not charged" row any more; the note says how other overheads are spread.
    expect(m.rows.some((r) => r.kind === 'rest' && /not charged/i.test(String(r.cells[0].value)))).toBe(false);
    expect(m.note).toMatch(/Other overheads are costs not related to any specific client/);
    expect(m.note).toMatch(/in proportion to each client’s revenue/);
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
    const share = (num(clientView(snap, 'ebitda'), 'Total = firm EBITDA', 3)! * 1586503) / 5288344;
    expect(num(m, 'Acme Retail', 1)).toBeCloseTo((1586503 - 322981.84 - share) / 1586503, 10);
    expect(m.note).toMatch(/allocated over the clients in proportion/);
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
    expect(sectionViews(snap, { org: 'mvy', clients: 'ebitda', lines: 'pct' }).map((m) => m.viewLabel)).toEqual(['Monthly vs YTD', 'EBITDA by Client', 'Profitability %']);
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
    expect(chartKindsFor('clients', 'pct')).toEqual(['bar', 'donut', 'line']);
    expect(chartKindFor('lines', 'pct', 'donut')).toBe('donut');
    expect(chartKindFor('org', 'mvy', 'donut')).toBe('bar');
    expect(chartKindFor('clients', 'cost', 'line')).toBe('line');
    expect(sectionModel(snap, 'org', 'mvy', 'donut').chart.kind).toBe('pair');
    expect(sectionViews(snap, DEFAULT_VIEWS, { clients: 'bar' }).map((m) => m.chartKind)).toEqual(['donut', 'bar', 'donut']);
  });

  it('carries the views and chart types to the export route', () => {
    expect(parseCharts('org:bar,clients:pie,lines:line')).toEqual({ org: 'bar', lines: 'line' });
    expect(exportQuery(DEFAULT_VIEWS, { org: 'bar' })).toBe('views=org%3Acomposition%2Cclients%3Acost%2Clines%3Acost&charts=org%3Abar');
    expect(exportQuery(DEFAULT_VIEWS, {})).toBe('views=org%3Acomposition%2Cclients%3Acost%2Clines%3Acost');
    expect(exportQuery({ org: 'composition', clients: 'ebitda', lines: 'revenue' }, {})).toBe('views=org%3Acomposition%2Cclients%3Aebitda%2Clines%3Arevenue');
  });

  it('shows the Organisation level in P&L Composition and Monthly vs YTD only, for every book', () => {
    // Owner, 10 Dec 2026: Cost Structure and Profit Contribution are hidden from every book.
    expect(visibleViewOptions('org').map((o) => o.key)).toEqual(['composition', 'mvy']);
    expect(visibleViewOptions('org', { org: ['mvy'] }).map((o) => o.key)).toEqual(['composition']);
    expect(sectionModel(snap, 'org', 'composition').viewMenu!.map((o) => o.label)).toEqual(['P&L Composition', 'Monthly vs YTD']);
    // A choice saved before the change, or asked for in a link, falls back to P&L Composition.
    for (const v of ['cost', 'contribution'] as const) {
      const m = sectionModel(snap, 'org', v, 'line');
      expect(m.view).toBe('composition');
      expect(m.viewLabel).toBe('P&L Composition');
      expect(m.chartKind).toBe('line');
    }
    expect(visibleViews({ org: 'contribution', clients: 'pct', lines: 'ebitda' })).toEqual({ org: 'composition', clients: 'pct', lines: 'ebitda' });
  });

  it('opens on P&L Composition, Cost by Client and Cost by Service Line, whose two Total cost rows show the same amount', () => {
    expect(DEFAULT_VIEWS).toEqual({ org: 'composition', clients: 'cost', lines: 'cost' });
    const [org, cli, line] = sectionViews(snap, DEFAULT_VIEWS, {});
    expect([org.viewLabel, cli.viewLabel, line.viewLabel]).toEqual(['P&L Composition', 'Cost by Client', 'Cost by Service Line']);
    const total = (m: SectionModel, col: number) => {
      const row = m.rows.at(-1)!;
      expect(row.kind).toBe('total');
      expect(String(row.cells[0].value)).toMatch(/^Total cost?$/);
      return row.cells[col].value;
    };
    // This month: Cost by Client's month column and Cost by Service Line's.
    const firm = statement.direct + statement.directOverheads + statement.corporateOverheads;
    expect([total(cli, 2), total(line, 1)]).toEqual([firm, firm]);
    expect(firm).toBe(statement.revenue - statement.ebitda);
    // The year to date agrees too.
    const firmYtd = ytd.pnl.direct + ytd.pnl.overheads;
    expect([total(cli, 3), total(line, 3)]).toEqual([firmYtd, firmYtd]);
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
    expect(cost.rows.at(-1)!.cells.map((c) => c.value)).toEqual(['Total cost', 2138537, 11862773 + 5097642]);
    expect(cost.cut).toBe(true);
    expect(compactTable(lineView(snap, 'revenue')).head).toEqual(['Service line', 'Revenue', 'EBITDA', 'Margin']);
    expect(compactTable(clientView(snap, 'ebitda')).head).toEqual(['Client', 'Total cost', 'EBITDA Nov-26', 'EBITDA YTD Apr–Nov']);
    const pct = compactTable(lineView(snap, 'pct'));
    expect(pct.head).toEqual(['Service line', 'Margin Nov-26', 'Margin YTD Apr–Nov']);
    expect(pct.cut).toBe(false);
  });
});

/**
 * A harder month on the same fixture, so every "rest" row is drawn: the sales file misses part of
 * the revenue for the month and for the year, one client was billed earlier in the year only, and a
 * corporate overhead no service line took sits in the month and in the year to date.
 */
const real = {
  ...snap,
  statement: {
    ...statement,
    corporateOverheads: 100000,
    unallocatedOverheads: 100000,
    ebitda: statement.ebitda - 100000,
    ebitdaPct: (statement.ebitda - 100000) / statement.revenue,
    pbt: statement.pbt - 100000,
    pat: statement.pat - 100000,
  },
  clients: { source: 'tally', revenue: 5000000, rows: clients.map((c, i) => (i === 0 ? { ...c, revenue: c.revenue - 288344, margin: c.margin - 288344, hours: 576.25 } : c)) },
  ytd: {
    ...ytd,
    pnl: { ...ytd.pnl, overheads: ytd.pnl.overheads + 300000, ebitda: ytd.pnl.ebitda - 300000, pat: ytd.pnl.pat - 300000 },
    ebitdaPct: (ytd.pnl.ebitda - 300000) / ytd.pnl.revenue,
    unallocatedOverheads: 300000,
    clients: [
      ...ytdClients.map((c, i) => (i === 1 ? { ...c, revenue: c.revenue - 1500000, margin: c.margin - 1500000 } : c)),
      { customer: 'Wayne Infra', revenue: 500000, hours: 120.5, cost: 86411.37, margin: 500000 - 86411.37 },
    ],
  },
} as MisSnapshot;

const VIEWS: Array<[string, (s: MisSnapshot) => SectionModel]> = [
  ...(['composition', 'cost', 'contribution', 'mvy'] as const).map((v): [string, (s: MisSnapshot) => SectionModel] => [`org ${v}`, (s) => orgView(s, v)]),
  ...(['cost', 'revenue', 'ebitda', 'pct'] as const).map((v): [string, (s: MisSnapshot) => SectionModel] => [`clients ${v}`, (s) => clientView(s, v)]),
  ...(['revenue', 'ebitda', 'pct', 'cost'] as const).map((v): [string, (s: MisSnapshot) => SectionModel] => [`lines ${v}`, (s) => lineView(s, v)]),
];
const SNAPS: Array<[string, MisSnapshot]> = [
  ['the reference month', snap],
  ['a month with every remainder row', real],
  ['a version without YTD', { ...real, ytd: undefined } as MisSnapshot],
];

/** The number the Excel report writes in a cell: money and hours to two decimals, a ratio as it is. */
function written(m: SectionModel, row: number, col: number): number | null {
  const c = m.rows[row]?.cells[col];
  if (!c || c.format === 'text' || typeof c.value !== 'number') return null;
  return c.format === 'pct' ? c.value : Math.round(c.value * 100) / 100;
}

/** Every `calc` of a table worked out over the table's own cells, with the cells it gets wrong. */
function calcDefects(m: SectionModel): { checked: number; defects: string[] } {
  const kinds = m.rows.map((r) => r.kind);
  const defects: string[] = [];
  let checked = 0;
  m.rows.forEach((r, row) =>
    r.cells.forEach((c, col) => {
      if (!c.calc) return;
      checked++;
      const where = `row ${row} "${m.rows[row].cells[0].value}", column ${col} "${m.head[col]}", calc ${c.calc}`;
      if (typeof c.value !== 'number') return void defects.push(`${where}: a calc on a cell with no figure`);
      const ctx: CalcContext = { row, col, kinds, ref: (rr, cc) => `${String.fromCharCode(65 + cc)}${rr + 1}`, val: (rr, cc) => written(m, rr, cc) };
      const got = resolveCalc(c.calc, ctx);
      if (!got) return void defects.push(`${where}: expected ${c.value}, got null`);
      if (!(Math.abs(got.value - c.value) <= (c.format === 'pct' ? 0.0001 : 0.011))) defects.push(`${where}: expected ${c.value}, got ${got.value} (${got.formula})`);
    }),
  );
  return { checked, defects };
}

describe('how each figure is worked out (calc and how)', () => {
  it('the harder month draws every remainder row', () => {
    const rest = (m: SectionModel) => m.rows.filter((r) => r.kind === 'rest').map((r) => r.cells[0].value);
    expect(rest(orgView(real, 'cost'))).toEqual(['Other costs']);
    expect(rest(clientView(real, 'revenue'))).toEqual(['Revenue not in the sales file']);
    expect(rest(clientView(real, 'ebitda'))).toEqual(['Revenue not in the sales file']);
    for (const v of ['revenue', 'ebitda', 'cost'] as const) expect(rest(lineView(real, v))).toEqual(['Unallocated corporate OH / not on a line']);
    expect(clientView(real, 'cost').rows.map((r) => r.cells[0].value)).toContain('Wayne Infra');
    for (const [, draw] of VIEWS) expect(draw(real).empty).toBeNull();
  });

  describe.each(SNAPS)('%s', (_name, s) => {
    it.each(VIEWS)('%s: every calc gives the figure the table shows', (_view, draw) => {
      const m = draw(s);
      expect(m.rows.length).toBeGreaterThan(0);
      expect(calcDefects(m).defects).toEqual([]);
    });

    it.each(VIEWS)('%s: every figure says how it is worked out', (_view, draw) => {
      const m = draw(s);
      const missing: string[] = [];
      m.rows.forEach((r, row) =>
        r.cells.forEach((c, col) => {
          if (c.format !== 'text' && typeof c.value === 'number' && !c.how?.trim()) missing.push(`row ${row} "${r.cells[0].value}", column ${col} "${m.head[col]}"`);
        }),
      );
      expect(missing).toEqual([]);
    });
  });

  it('every view carries at least one calc when YTD is present', () => {
    for (const [name, draw] of VIEWS) expect(calcDefects(draw(real)).checked, name).toBeGreaterThan(0);
  });

  it('a cell with no figure carries no calc', () => {
    for (const [, s] of SNAPS) for (const [, draw] of VIEWS) for (const r of draw(s).rows) for (const c of r.cells) if (typeof c.value !== 'number') expect(c.calc).toBeUndefined();
  });
});

describe('formulas never point at each other in a circle', () => {
  /** The cells a cell's formula reads, as "row:col", from its tokens (`src/lib/mis/report/calc.ts`). */
  function reads(m: SectionModel, row: number, col: number): string[] {
    const calc = m.rows[row].cells[col].calc ?? '';
    const n = m.rows.length;
    const out: string[] = [];
    for (const t of calc.matchAll(/\{([^}]*)\}/g)) {
      const body = t[1];
      if (body === 'sum') for (let r = 0; r < row; r++) out.push(`${r}:${col}`);
      else if (body === 'plain') m.rows.forEach((x, r) => !x.kind && r !== row && out.push(`${r}:${col}`));
      else {
        let r = row;
        let c = col;
        for (const part of body.split(',')) {
          const [k, v] = part.split(':');
          if (k === 'i') r = Number(v) < 0 ? n + Number(v) : Number(v);
          else c = Number(v);
        }
        out.push(`${r}:${c}`);
      }
    }
    return out;
  }
  function hasCycle(m: SectionModel): string | null {
    const state = new Map<string, 'open' | 'done'>();
    const visit = (key: string): string | null => {
      if (state.get(key) === 'done') return null;
      if (state.get(key) === 'open') return key;
      state.set(key, 'open');
      const [r, c] = key.split(':').map(Number);
      for (const next of m.rows[r]?.cells[c]?.calc ? reads(m, r, c) : []) {
        const found = visit(next);
        if (found) return found;
      }
      state.set(key, 'done');
      return null;
    };
    for (let r = 0; r < m.rows.length; r++)
      for (let c = 0; c < m.rows[r].cells.length; c++) {
        const found = visit(`${r}:${c}`);
        if (found) return found;
      }
    return null;
  }

  it('holds for every view, including tables with a rest row and a total', () => {
    const snaps = { snap, real, realNoYtd: { ...real, ytd: null } as MisSnapshot };
    for (const [name, s] of Object.entries(snaps))
      for (const section of ['org', 'clients', 'lines'] as const)
        for (const o of VIEW_OPTIONS[section] as Array<{ key: string }>) {
          const m = sectionView(s, section, o.key);
          expect(hasCycle(m), `${name} ${section}:${o.key}`).toBeNull();
        }
  });

  it('keeps the rest row’s figure and words when it drops its formula', () => {
    const rows = withoutCycles([
      {
        cells: [
          { value: 'A', format: 'text' },
          { value: 6, format: 'money' },
        ],
      },
      {
        kind: 'rest',
        cells: [
          { value: 'Rest', format: 'text' },
          { value: 4, format: 'money', calc: '{i:-1}-{plain}', how: 'Total less the rows above.' },
        ],
      },
      {
        kind: 'total',
        cells: [
          { value: 'Total', format: 'text' },
          { value: 10, format: 'money', calc: '{sum}' },
        ],
      },
    ]);
    expect(rows[1].cells[1]).toEqual({ value: 4, format: 'money', how: 'Total less the rows above.' });
    expect(rows[2].cells[1].calc).toBe('{sum}');
  });
});

describe('performance bands (owner, 10 Dec 2026)', () => {
  it('counts this month’s clients per band for the email’s client health line', () => {
    const h = clientHealth(snap)!;
    const pct = clientView(snap, 'pct');
    const count = (b: string) => pct.rows.filter((r) => r.band === b).length;
    expect(h.rule).toEqual(pct.bands);
    expect([h.good, h.average, h.bad]).toEqual([count('good'), count('average'), count('bad')]);
    expect(clientHealth({ ...snap, clients: null })).toBeNull();
  });

  const bandsByName = (m: SectionModel) => new Map(m.rows.filter((r) => r.band).map((r) => [r.cells[0].value, r.band]));

  it('draws Revenue and Cost by Client as each client’s share, with no band colours (owner, 10 Dec 2026)', () => {
    for (const v of ['revenue', 'cost'] as const) {
      const m = clientView(snap, v);
      expect(m.bands?.over).toBe('clients');
      const c = m.chart as Extract<SectionModel['chart'], { kind: 'donut' }>;
      expect(c.items.length).toBeLessThanOrEqual(DONUT_NAMED + 1);
      expect(c.items.filter((i) => i.band && i.band !== 'none')).toEqual([]);
      for (let i = 1; i < c.items.length; i++) if (!c.items[i].label.startsWith('Others')) expect(c.items[i - 1].value).toBeGreaterThanOrEqual(c.items[i].value);
      const total = c.items.reduce((t, i) => t + i.value, 0);
      const want = clients.reduce((t, x) => t + (v === 'revenue' ? x.revenue : x.cost), 0);
      expect(Math.round(total * 100)).toBe(Math.round(want * 100));
    }
  });

  it('gives a client the same band in every view, and its margin decides it', () => {
    const pct = clientView(snap, 'pct');
    const rule = pct.bands!;
    expect(rule.average).toBeGreaterThan(0);
    for (const r of pct.rows.filter((x) => x.band)) {
      const margin = r.cells[1].value as number;
      expect(r.band).toBe(margin >= rule.good ? 'good' : margin >= rule.floor ? 'average' : 'bad');
    }
    const want = bandsByName(pct);
    for (const v of ['revenue', 'cost', 'ebitda'] as const) {
      for (const [name, band] of bandsByName(clientView(snap, v))) expect(band).toBe(want.get(name));
    }
    const bars = (pct.chart as Extract<SectionModel['chart'], { kind: 'bar' }>).items;
    for (const b of bars) expect(b.band).toBe(want.get(b.label));
  });

  it('draws Revenue by service line as each line’s share, the bands staying on the table and the bars', () => {
    const m = lineView(snap, 'revenue');
    const totalRevenue = lines.reduce((t, l) => t + l.revenue, 0);
    const totalEbitda = lines.reduce((t, l) => t + l.ebitda, 0);
    expect(m.bands?.average).toBeCloseTo(totalEbitda / totalRevenue, 10);
    const items = (m.chart as Extract<SectionModel['chart'], { kind: 'donut' }>).items;
    expect(items.map((i) => i.label)).toEqual([...lines].sort((a, b) => b.revenue - a.revenue).map((l) => l.name));
    expect(items.every((i) => !i.band)).toBe(true);
    expect(m.rows.filter((r) => r.band && r.band !== 'none').length).toBe(lines.length);
    const bars = (lineView(snap, 'pct').chart as Extract<SectionModel['chart'], { kind: 'bar' }>).items;
    for (const i of bars) {
      const l = lines.find((x) => x.name === i.label)!;
      expect(i.band).toBe(l.ebitda / l.revenue >= m.bands!.good ? 'good' : l.ebitda / l.revenue >= m.bands!.floor ? 'average' : 'bad');
      expect(i.note).toMatch(/^(Good|Average|Bad) · EBITDA \d+\.\d%$/);
    }
  });

  it('has no bands, and the old colours, without a sales file', () => {
    const noSales = { ...snap, clients: { source: null, revenue: null, rows: clients.map((c) => ({ ...c, revenue: null, margin: null })) } } as MisSnapshot;
    const m = clientView(noSales, 'cost');
    expect(m.bands).toBeUndefined();
    expect((m.chart as Extract<SectionModel['chart'], { kind: 'donut' }>).items.every((i) => !i.band)).toBe(true);
  });

  it('leaves the Organisation level without bands', () => {
    expect(orgView(snap, 'composition').bands).toBeUndefined();
  });

  it('keeps the bands on the bars when a margin view is drawn as another chart type', () => {
    const m = withChartKind(clientView(snap, 'pct'), 'line');
    expect(m.bands).toBeTruthy();
    const bar = withChartKind(clientView(snap, 'ebitda'), 'bar');
    expect((bar.chart as Extract<SectionModel['chart'], { kind: 'bar' }>).items.every((i) => i.band)).toBe(true);
  });
});

describe('banded client bars: top five and bottom five (owner, 10 Dec 2026)', () => {
  const many = Array.from({ length: 16 }, (_, i) => ({ customer: `Client ${String(i + 1).padStart(2, '0')}`, revenue: 1000000 - i * 30000, hours: 100, cost: 200000 + i * 40000 })).map((c) => ({ ...c, margin: c.revenue - c.cost }));
  const crowd = { ...snap, clients: { source: 'tally', revenue: snap.statement.revenue, rows: many }, ytd: null } as MisSnapshot;

  it('draws the best five, one grey bar for the clients in between, and the worst five', () => {
    for (const v of ['ebitda', 'pct'] as const) {
      const bars = (clientView(crowd, v).chart as Extract<SectionModel['chart'], { kind: 'bar' }>).items;
      expect(bars).toHaveLength(11);
      expect(bars[5]).toMatchObject({ label: '6 clients in between', band: 'none' });
      expect(bars[5].members).toHaveLength(6);
      const ends = [...bars.slice(0, 5), ...bars.slice(6)];
      for (let i = 1; i < ends.length; i++) expect(ends[i - 1].value).toBeGreaterThanOrEqual(ends[i].value);
    }
  });

  it('draws EBITDA as a donut of the profit: the six biggest, Others, and the losses listed after', () => {
    const shifted = { ...crowd, clients: { ...crowd.clients!, rows: many.map((x, i) => (i > 12 ? { ...x, revenue: 1000 } : x)) } } as MisSnapshot;
    const m = clientView(shifted, 'ebitda');
    const c = withChartKind(m, 'donut').chart as Extract<SectionModel['chart'], { kind: 'donut' }>;
    const profit = m.rows.filter((r) => !r.kind).map((r) => r.cells[5].value as number);
    expect(c.items.slice(0, DONUT_NAMED).every((i) => i.value > 0 && !i.band)).toBe(true);
    expect(c.items[DONUT_NAMED]).toMatchObject({ band: 'none' });
    expect(c.items[DONUT_NAMED].label).toMatch(/^Others \(\d+\)$/);
    const losses = c.items.filter((i) => i.value < 0);
    expect(losses.length).toBe(profit.filter((x) => x < -0.5).length);
    expect(losses.length).toBeGreaterThan(0);
    expect(c.items.slice(-losses.length)).toEqual(losses);
    expect(c.centre).toBeCloseTo(c.items.reduce((t, i) => t + Math.max(0, i.value), 0), 6);
  });

  it('draws Profitability % as a donut of margin ranges that counts every client', () => {
    const c = withChartKind(clientView(crowd, 'pct'), 'donut').chart as Extract<SectionModel['chart'], { kind: 'donut' }>;
    expect(c).toMatchObject({ format: 'count', centreFormat: 'pct', centreLabel: 'Firm margin' });
    expect(c.items.reduce((t, i) => t + i.value, 0)).toBe(16);
    for (const i of c.items) expect(i.label).toMatch(/^(50% and above|\d+% – \d+%|Loss) · \d+ clients?$/);
  });

  it('keeps every client in the table', () => {
    expect(clientView(crowd, 'pct').rows.filter((r) => r.band).length).toBe(16);
  });
});

describe('donut slices (owner, 10 Dec 2026)', () => {
  const items = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `C${i + 1}`, value: 100 - i, band: 'good' as const }));

  it('names the six biggest and adds the rest up as one grey Others slice that names them', () => {
    const out = shareSlices(items(10));
    expect(out.map((i) => i.label)).toEqual(['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'Others (4)']);
    expect(out[6]).toMatchObject({ value: 94 + 93 + 92 + 91, band: 'none', members: ['C7', 'C8', 'C9', 'C10'] });
    expect(out.slice(0, 6).every((i) => !i.band)).toBe(true);
  });

  it('keeps a single left-over item by name, in grey, and lists losses after the slices', () => {
    const out = shareSlices([...items(7), { label: 'Down', value: -40, band: 'bad' as const }]);
    expect(out.map((i) => i.label)).toEqual(['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'Down']);
    expect(out[6].band).toBe('none');
    expect(out[7]).toEqual({ label: 'Down', value: -40 });
  });

  it('sorts the slices by size and keeps a row with no margin of its own grey', () => {
    const out = shareSlices([
      { label: 'A', value: 10 },
      { label: 'Unallocated', value: 30, band: 'none' },
      { label: 'B', value: 20 },
    ]);
    expect(out).toEqual([{ label: 'Unallocated', value: 30, band: 'none' }, { label: 'B', value: 20 }, { label: 'A', value: 10 }]);
  });

  it('groups margins into fixed 10-point ranges, best first, with no empty range', () => {
    const out = rangeSlices(
      [
        { name: 'A', margin: 0.62 },
        { name: 'B', margin: 0.5 },
        { name: 'C', margin: 0.41 },
        { name: 'D', margin: 0.2 },
        { name: 'E', margin: 0 },
        { name: 'F', margin: -0.1 },
        { name: 'G', margin: 1, noCost: true },
      ],
      ['line', 'lines'],
    );
    expect(out.map((i) => [i.label, i.value, i.band])).toEqual([
      ['50% and above · 2 lines', 2, 'm50'],
      ['40% – 50% · 1 line', 1, 'm40'],
      ['20% – 30% · 1 line', 1, 'm20'],
      ['0% – 20% · 1 line', 1, 'm0'],
      ['Loss · 1 line', 1, 'loss'],
      ['No cost allocated · 1 line', 1, 'none'],
    ]);
    expect(out[0].members).toEqual(['A', 'B']);
  });

  it('shows a service line with revenue and no cost as No cost allocated, not 100%', () => {
    const c = withChartKind(lineView(snap, 'pct'), 'donut').chart as Extract<SectionModel['chart'], { kind: 'donut' }>;
    expect(c.format).toBe('count');
    expect(c.items.reduce((t, i) => t + i.value, 0)).toBe(lines.filter((l) => Math.abs(l.revenue) >= 0.5 || Math.abs(l.revenue - l.ebitda) >= 0.5).length);
  });
});
