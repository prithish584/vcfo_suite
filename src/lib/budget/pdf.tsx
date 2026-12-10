import 'server-only';

import { money, type DocCells, type DocColumn, type KpiData, type RowGroup } from '@/lib/doc-kit';
import { ListDoc, renderDocPdf, type ListSection } from '@/lib/doc-kit/pdf';
import { computeBudget, rollUp, sumSeries, toReportCurrency, type BudgetResult } from './engine';
import { fyName, type BudgetState, type BudgetStatus } from './model';
import { advanceTaxSchedule, computeTax, type TaxActuals, type TaxCalc } from './tax';
import { VARIANCE_STATUS_LABEL, entriesOfMonth, monthBudget, taxActualsOf, type VarianceData } from './variance';

/**
 * The board pack on the SBC document kit: the budget by quarter, headcount, departments and cash,
 * on A4 landscape, with the approval in the header. It reads only what the engine returns, so it
 * matches the screen. When income tax is on it adds the advance tax computation and instalments,
 * and when the viewer may see the Variance tab it adds one summary line for each month that has a
 * status.
 */

const QUARTERS = ['Q1', 'Q2', 'Q3', 'Q4'] as const;
/** A rupee amount, rounded; zero is left empty so the table shows a dash. */
const rupees = (n: number): number | null => (Math.round(n) === 0 ? null : Math.round(n));

const money_ = (key: string, label: string, width = 1.3): DocColumn => ({ key, label, kind: 'money', width });
const QUARTER_COLUMNS = (first: string): DocColumn[] => [{ key: 'name', label: first, width: 3.2 }, ...QUARTERS.map((q, i) => money_(`q${i}`, q)), money_('year', 'Year')];

function seriesCells(name: string, series: number[]): DocCells {
  const q = rollUp(series, 3);
  return { name, q0: rupees(q[0]), q1: rupees(q[1]), q2: rupees(q[2]), q3: rupees(q[3]), year: rupees(sumSeries(series)) };
}

function lineSection(st: BudgetState['settings'], r: BudgetResult, taxOn: boolean): ListSection {
  const groups: RowGroup[] = r.groups
    .map((g) => ({
      label: g.group,
      rows: g.lineIds.filter((id) => sumSeries(r.lines[id]) !== 0).map((id) => seriesCells(st.lines.find((l) => l.id === id)?.name ?? id, r.lines[id])),
      subtotal: seriesCells(`Total ${g.group}`, g.total),
    }))
    .filter((g) => g.rows.length > 0);
  const summary = [seriesCells('Total operating cost', r.operating), ...(taxOn ? [seriesCells('Income tax (estimate)', r.tax)] : [])];
  return { title: 'Budget by line (INR)', columns: QUARTER_COLUMNS('Line'), groups: [...groups, { label: 'Summary', rows: summary }], totals: seriesCells('Total cost', r.grandTotal) };
}

function departmentSections(r: BudgetResult): ListSection[] {
  const named = (list: { id: string; name: string; total: number[] }[]) => list.map((d) => seriesCells(d.name, d.total));
  const out: ListSection[] = [{ title: 'Cost by department (INR)', columns: QUARTER_COLUMNS('Department'), rows: named(r.byDepartment) }];
  if (r.byLocation.length > 1) out.push({ title: 'Cost by location (INR)', columns: QUARTER_COLUMNS('Location'), rows: named(r.byLocation) });
  out.push({ title: 'Cash flow (INR)', columns: QUARTER_COLUMNS('Cash'), rows: [seriesCells('Payments', r.cash.outflow)], totals: seriesCells('Funds to request', r.cash.fundsRequest) });
  return out;
}

const TAX_COLUMNS: DocColumn[] = [
  { key: 'line', label: 'Line', width: 4 },
  { key: 'budget', label: 'Budget', kind: 'money' },
  { key: 'latest', label: 'Latest estimate', kind: 'money' },
  { key: 'change', label: 'Change', kind: 'money' },
];

/** The income tax computation (budget against latest estimate): three blocks, each closing with its key line, then the tax. */
function taxSections(state: BudgetState, r: BudgetResult, actuals: TaxActuals | null): ListSection[] {
  const budget: TaxCalc = r.taxDetail;
  const latest = actuals ? computeTax(state.settings, state.rows, r, actuals) : budget;
  const b = budget.totals;
  const l = latest.totals;
  const line = (line: string, bv: number, lv: number): DocCells => ({ line, budget: rupees(bv), latest: rupees(lv), change: rupees(lv - bv) });
  const cost: DocCells[] = [line('Total operating cost (Master Budget lines)', b.opex, l.opex)];
  if (b.gst || l.gst) cost.push(line('Less: GST inside the cost', -b.gst, -l.gst));
  if (b.capitalised || l.capitalised) cost.push(line('Less: lines capitalised into an asset block', -b.capitalised, -l.capitalised));
  cost.push(line('Less: depreciation line in the Master Budget', -b.masterDepreciation, -l.masterDepreciation));
  if (latest.insuranceOn) {
    cost.push(line('Less: insurance as booked or paid', -b.insuranceBooked, -l.insuranceBooked));
    cost.push(line('Add: insurance on a prepaid basis', b.insurancePrepaid, l.insurancePrepaid));
  }
  cost.push(line('Add: depreciation as per Companies Act 2013', b.cosDepreciation, l.cosDepreciation));
  const groups: RowGroup[] = [
    { label: 'Cost base', rows: cost, subtotal: line('Cost base for the mark-up', b.base, l.base) },
    { label: 'Profit', rows: [line('Revenue (cost base + mark-up)', b.revenue, l.revenue)], subtotal: line('Profit before tax', b.profitBeforeTax, l.profitBeforeTax) },
    {
      label: 'Taxable income',
      rows: [
        line('Add: gratuity', b.gratuity, l.gratuity),
        line('Add: leave encashment', b.leave, l.leave),
        line('Add: depreciation as per Companies Act 2013', b.cosDepreciation, l.cosDepreciation),
        line('Less: depreciation as per Income-tax Act', -b.itDepreciation, -l.itDepreciation),
      ],
      subtotal: line('Taxable income', b.taxable, l.taxable),
    },
  ];
  const instalments: DocColumn[] = [
    { key: 'due', label: 'Due date', width: 1.4 },
    { key: 'quarter', label: 'Quarter' },
    { key: 'basis', label: 'Basis' },
    money_('tax', 'Tax for the year', 1.2),
    { key: 'pct', label: 'Cumulative %', align: 'right' },
    money_('cum', 'Cumulative due', 1.2),
    money_('before', 'Paid earlier', 1.2),
    money_('payable', 'Payable', 1.2),
    money_('paid', 'Actual paid', 1.2),
  ];
  const schedule = advanceTaxSchedule(state.settings, state.rows, r, actuals).map((i) => ({ due: i.dueLabel, quarter: i.quarter, basis: i.basis, tax: rupees(i.taxForYear), pct: `${i.cumulativePct}%`, cum: rupees(i.cumulativeDue), before: rupees(i.paidBefore), payable: rupees(i.payable), paid: i.actualPaid == null ? null : rupees(i.actualPaid) }));
  return [
    { title: 'Income tax computation (INR)', note: `Effective rate ${(latest.effectiveRate * 100).toFixed(3)}%`, columns: TAX_COLUMNS, groups, totals: line('Income tax for the year', b.tax, l.tax) },
    { title: 'Advance tax instalments (INR)', columns: instalments, rows: schedule },
  ];
}

const VARIANCE_COLUMNS: DocColumn[] = [
  { key: 'month', label: 'Month', width: 0.9 },
  { key: 'status', label: 'Status', kind: 'status', width: 1.1 },
  money_('budget', 'Budget', 1.2),
  money_('actual', 'Actual', 1.2),
  money_('variance', 'Variance', 1.2),
  { key: 'pct', label: '%', align: 'right', width: 0.8 },
  { key: 'over', label: 'Lines over', kind: 'number', width: 0.8 },
  money_('taxBudget', 'Advance tax budget', 1.2),
  money_('taxPaid', 'Advance tax paid', 1.2),
  { key: 'hcBudget', label: 'Headcount budget', kind: 'number', width: 1 },
  { key: 'hcActual', label: 'Headcount actual', kind: 'number', width: 1 },
];

/** One line for each month of the Variance tab that has a status: totals, variance and headcount. */
function varianceSection(state: BudgetState, r: BudgetResult, data: VarianceData): ListSection {
  const st = state.settings;
  const rows = data.months
    .filter((m) => m.status !== 'open')
    .map((m) => {
      const budget = monthBudget(state, r, m.monthIndex, m.status === 'approved' ? m.budgetSnapshot : null);
      const entries = entriesOfMonth(st, data.actuals, m.monthIndex);
      const bTotal = Object.values(budget.lines).reduce((a, v) => a + v, 0);
      const aTotal = entries.reduce((a, e) => a + (e.amount ?? 0), 0);
      const v = bTotal - aTotal;
      const over = entries.filter((e) => e.amount != null && e.amount > (budget.lines[e.lineId] ?? 0) + 0.5).length;
      return { month: r.labels[m.monthIndex], status: VARIANCE_STATUS_LABEL[m.status], budget: rupees(bTotal), actual: rupees(aTotal), variance: rupees(v), pct: bTotal ? `${((v / bTotal) * 100).toFixed(1)}%` : '', over, taxBudget: rupees(budget.advanceTax), taxPaid: m.advanceTaxPaid == null ? null : rupees(m.advanceTaxPaid), hcBudget: budget.headcount, hcActual: m.headcount };
    });
  return { title: 'Variance by month (INR)', columns: VARIANCE_COLUMNS, rows };
}

function kpisOf(st: BudgetState['settings'], r: BudgetResult, taxOn: boolean): KpiData[] {
  const report = toReportCurrency(st, r.grandTotal);
  const exact = (n: number) => money(Math.round(n));
  return [
    { label: 'Total cost', value: exact(sumSeries(r.grandTotal)), change: report ? `${st.reportCurrency} ${Math.round(sumSeries(report)).toLocaleString('en-IN')}` : undefined, icon: '₹' },
    { label: 'Operating cost', value: exact(sumSeries(r.operating)), icon: '₹' },
    ...(taxOn ? [{ label: 'Income tax (estimate)', value: exact(sumSeries(r.tax)), icon: '%' }] : []),
    { label: 'Closing headcount', value: String(Math.round(r.headcount.closing[11])), change: `${Math.round(sumSeries(r.headcount.joiners))} joiners, ${Math.round(sumSeries(r.headcount.exits))} exits`, icon: 'H' },
    { label: 'Cost per employee per month', value: exact(r.costPerEmployeeMonth), icon: '₹' },
  ];
}

export type BudgetPdfInput = { state: BudgetState; status: BudgetStatus; version: number; approvedByName: string | null; approvedAt: string | null; companyName: string; variance?: VarianceData | null };

function standing({ status, approvedByName, approvedAt, version }: BudgetPdfInput): string {
  if (status === 'approved') return `Approved by ${approvedByName ?? 'the client'}${approvedAt ? ` on ${approvedAt.slice(0, 10)}` : ''}, version ${version}`;
  return status === 'published' ? `Version ${version}, waiting for approval` : 'Draft, not published';
}

export async function renderBudgetPdf(input: BudgetPdfInput): Promise<Uint8Array> {
  const { state, variance = null } = input;
  const st = state.settings;
  const r = computeBudget(state);
  const taxOn = st.tax.mode === 'cost_plus';
  const taxActuals = variance ? taxActualsOf(st, variance.months, variance.actuals) : null;
  const hasVariance = !!variance && variance.months.some((m) => m.status !== 'open');
  const sections = [
    lineSection(st, r, taxOn),
    ...departmentSections(r),
    ...(taxOn ? taxSections(state, r, taxActuals?.approved.some(Boolean) ? taxActuals : null) : []),
    ...(hasVariance && variance ? [varianceSection(state, r, variance)] : []),
  ];
  const notes = [
    ...(taxOn ? ['Income tax is an estimate from the assumptions in the budget. It is an estimate under the Income-tax Act 2025 with no marginal relief, MAT, TDS or TCS credit, or interest for late payment. It is not tax advice.'] : []),
    ...(hasVariance ? ['Variance = Budget - Actual. A negative figure means more was spent than budgeted. An approved month uses the budget kept when it was approved.'] : []),
  ];
  const meta = { title: st.title, client: input.companyName, subtitle: standing(input), period: { label: fyName(st), version: input.version } };
  const buffer = await renderDocPdf(<ListDoc meta={meta} kpis={kpisOf(st, r, taxOn)} sections={sections} notes={notes} orientation="landscape" />);
  return new Uint8Array(buffer);
}
