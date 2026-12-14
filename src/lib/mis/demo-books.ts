import ExcelJS from 'exceljs';
import { DEMO_BOOK_NAMES } from './demo-book-names';

/**
 * MIS — the three demo books (owner, 3 Dec 2026, for showing how the MIS works). Pure: a book's
 * set-up and each month's files, built in memory from a seeded random, so every run gives the same
 * invented figures. `src/db/repositories/mis/demo-books.ts` runs them through the app's own stage,
 * apply and publish code; `scripts/seed-mis-demo-books.ts` and the MIS page's "Load demo books"
 * button both call it.
 */

export type DemoBookConfig = {
  orgName: string;
  /** Seeds the random, so the book's figures never change between runs. */
  seed: number;
  /** Size against the first book (salaries and ledger amounts are multiplied by it). */
  scale: number;
  /** Employee code prefix: NW001 … */
  prefix: string;
  /** The four clients, in the order of their usual revenue share. */
  clients: [string, string, string, string];
};

export const DEMO_BOOKS: DemoBookConfig[] = [
  { orgName: 'Demo Northwind Advisory', seed: 20260401, scale: 1, prefix: 'NW', clients: ['Acme Retail', 'Globex Pharma', 'Initech Labs', 'Umbrella Logistics'] },
  { orgName: 'Demo Bluewave Technologies', seed: 20261111, scale: 1.6, prefix: 'BW', clients: ['Orbit Fintech', 'Helios Energy', 'Nimbus Healthcare', 'Vertex Motors'] },
  { orgName: 'Demo Crestline Logistics', seed: 20267777, scale: 0.7, prefix: 'CL', clients: ['Harbor Foods', 'Pinnacle Textiles', 'Sterling Hotels', 'Atlas Cargo'] },
];

export { DEMO_BOOK_NAMES };
if (DEMO_BOOKS.some((b, i) => b.orgName !== DEMO_BOOK_NAMES[i])) throw new Error('DEMO_BOOK_NAMES is out of step with DEMO_BOOKS');

/** April to November 2026: April to October are published, November is left as a draft. */
export const DEMO_MONTHS = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];

/** The settings every demo book gets: the trial look and the views the owner took out (3 Dec 2026). */
export const DEMO_SETTINGS = {
  amountsIn: 'lakhs' as const,
  closeDayTarget: 7,
  dashboardStyle: 'sbc' as const,
  hiddenViews: { org: ['contribution', 'cost'] },
};

/** The CFO notes added to the last two months. `{2}` and `{4}` stand for the second and fourth client. */
export const DEMO_NOTES = [
  { category: 'margin' as const, flag: 'info' as const, text: 'Advisory margin held steady as the {2} retainer renewed at the revised rate.' },
  { category: 'customers' as const, flag: 'needs_decision' as const, text: '{4} hours are rising without a matching fee change; propose a scope review.' },
  { category: 'cash' as const, flag: 'info' as const, text: 'Collections were on time; the FD interest is shown under other income.' },
];

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const round = (n: number) => Math.round(n);

type HeadSpec = { name: string; type: string; line: string | null; ledgers: Array<{ ledger: string; side: 'dr' | 'cr'; base: number }> };
type Employee = { code: string; name: string; line: string; sub: string; gross: number };
type Person = Employee & { monthGross: number; hours: Record<string, number>; total: number };

/** One demo book: its set-up, and a month-by-month builder of its files. The random is the book's own. */
export function demoBook(cfg: DemoBookConfig) {
  let seed = cfg.seed;
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const S = (n: number) => Math.round(n * cfg.scale);
  const [c1, c2, c3, c4] = cfg.clients;
  const company = cfg.orgName.replace(/^Demo /, '');

  /** SBC's four service lines and the Corporate pool, with each line's share of the pool. */
  const lines = [
    { code: 'BSS', name: 'Business Support Services', kind: 'line' as const, oh: 0.35 },
    { code: 'TA', name: 'Talent Acquisition', kind: 'line' as const, oh: 0.3 },
    { code: 'RE', name: 'Real Estate', kind: 'line' as const, oh: 0.15 },
    { code: 'Consulting', name: 'Consulting', kind: 'line' as const, oh: 0.2 },
    { code: 'Corporate', name: 'Corporate', kind: 'overhead_pool' as const, oh: 0 },
  ];

  const p = cfg.prefix;
  const employees: Employee[] = [
    { code: `${p}001`, name: 'Ananya Iyer', line: 'TA', sub: 'Tech hiring', gross: S(145000) },
    { code: `${p}002`, name: 'Rohit Menon', line: 'TA', sub: 'Tech hiring', gross: S(98000) },
    { code: `${p}003`, name: 'Sneha Kulkarni', line: 'TA', sub: 'Leadership', gross: S(120000) },
    { code: `${p}004`, name: 'Vikram Shetty', line: 'BSS', sub: 'HR Ops', gross: S(88000) },
    { code: `${p}005`, name: 'Priya Nair', line: 'BSS', sub: 'HR Ops', gross: S(76000) },
    { code: `${p}006`, name: 'Karthik Reddy', line: 'BSS', sub: 'Payroll', gross: S(92000) },
    { code: `${p}007`, name: 'Meera Joshi', line: 'BSS', sub: 'Payroll', gross: S(68000) },
    { code: `${p}008`, name: 'Arjun Rao', line: 'Consulting', sub: 'Finance', gross: S(185000) },
    { code: `${p}009`, name: 'Divya Pillai', line: 'Consulting', sub: 'Finance', gross: S(132000) },
    { code: `${p}010`, name: 'Sameer Khan', line: 'Consulting', sub: 'Tax', gross: S(110000) },
    { code: `${p}011`, name: 'Lakshmi Varma', line: 'Corporate', sub: 'Admin', gross: S(72000) },
    { code: `${p}012`, name: 'Farhan Siddiqui', line: 'Corporate', sub: 'Finance team', gross: S(95000) },
    { code: `${p}013`, name: 'Naveen Gowda', line: 'RE', sub: 'Leasing', gross: S(104000) },
    { code: `${p}014`, name: 'Ritika Bansal', line: 'RE', sub: 'Transactions', gross: S(89000) },
  ];

  const internal = `${company.split(' ')[0]}-Internal`;
  const columns = [
    { name: c1, kind: 'customer' as const },
    { name: c2, kind: 'customer' as const },
    { name: c3, kind: 'customer' as const },
    { name: c4, kind: 'customer' as const },
    { name: internal, kind: 'internal' as const },
    { name: 'Pre-Sales', kind: 'presales' as const },
  ];

  /** Report heads and the Tally ledgers mapped to each. `side` is the side a month's entry falls on. */
  const heads: HeadSpec[] = [
    { name: 'Revenue - TA', type: 'revenue', line: 'TA', ledgers: [{ ledger: 'Recruitment Fees', side: 'cr', base: S(1250000) }] },
    { name: 'Revenue - BSS', type: 'revenue', line: 'BSS', ledgers: [{ ledger: 'HR Outsourcing Income', side: 'cr', base: S(980000) }, { ledger: 'Payroll Processing Income', side: 'cr', base: S(420000) }] },
    { name: 'Revenue - RE', type: 'revenue', line: 'RE', ledgers: [{ ledger: 'Property Advisory Fees', side: 'cr', base: S(560000) }] },
    { name: 'Revenue - Consulting', type: 'revenue', line: 'Consulting', ledgers: [{ ledger: 'Consulting Fees', side: 'cr', base: S(1150000) }] },
    { name: 'Salaries - TA', type: 'direct', line: 'TA', ledgers: [{ ledger: 'Salary - TA', side: 'dr', base: 0 }] },
    { name: 'Salaries - BSS', type: 'direct', line: 'BSS', ledgers: [{ ledger: 'Salary - BSS', side: 'dr', base: 0 }] },
    { name: 'Salaries - RE', type: 'direct', line: 'RE', ledgers: [{ ledger: 'Salary - RE', side: 'dr', base: 0 }] },
    { name: 'Salaries - Consulting', type: 'direct', line: 'Consulting', ledgers: [{ ledger: 'Salary - Consulting', side: 'dr', base: 0 }] },
    { name: 'Job Portal Costs', type: 'direct', line: 'TA', ledgers: [{ ledger: 'Naukri & LinkedIn Subscriptions', side: 'dr', base: S(85000) }] },
    { name: 'Corporate Salaries', type: 'overhead', line: 'Corporate', ledgers: [{ ledger: 'Salary - Corporate', side: 'dr', base: 0 }] },
    { name: 'Rent', type: 'overhead', line: 'Corporate', ledgers: [{ ledger: 'Office Rent', side: 'dr', base: S(210000) }] },
    { name: 'Software & IT', type: 'overhead', line: 'Corporate', ledgers: [{ ledger: 'Software Subscriptions', side: 'dr', base: S(64000) }, { ledger: 'Internet Charges', side: 'dr', base: S(12000) }] },
    { name: 'Travel', type: 'overhead', line: 'Corporate', ledgers: [{ ledger: 'Travelling Expenses', side: 'dr', base: S(48000) }] },
    { name: 'Professional Fees', type: 'overhead', line: 'Corporate', ledgers: [{ ledger: 'Audit Fees', side: 'dr', base: S(35000) }] },
    { name: 'Other Income', type: 'other_income', line: 'Corporate', ledgers: [{ ledger: 'Interest on FD', side: 'cr', base: S(22000) }] },
    { name: 'Depreciation', type: 'depreciation', line: 'Corporate', ledgers: [{ ledger: 'Depreciation', side: 'dr', base: S(38000) }] },
    { name: 'Finance Cost', type: 'interest', line: 'Corporate', ledgers: [{ ledger: 'Bank Charges & Interest', side: 'dr', base: S(9000) }] },
    { name: 'Income Tax', type: 'tax', line: 'Corporate', ledgers: [{ ledger: 'Provision for Income Tax', side: 'dr', base: 0 }] },
    { name: 'Bank', type: 'cash', line: null, ledgers: [{ ledger: 'HDFC Bank Current A/c', side: 'dr', base: 0 }] },
    { name: 'Balance sheet', type: 'not_in_mis', line: null, ledgers: [{ ledger: 'Accumulated Depreciation', side: 'cr', base: 0 }, { ledger: 'Income Tax Payable', side: 'cr', base: 0 }] },
  ];

  /** The month's people: pay with a raise from July, and hours spread over two or three clients. */
  function monthPeople(i: number): Person[] {
    return employees.map((e) => {
      const monthGross = round(e.gross * (1 + (i >= 3 ? 0.06 : 0)) * (0.98 + rand() * 0.04));
      const total = 160 + round(rand() * 24);
      const hours: Record<string, number> = {};
      // Corporate staff book internal time; everyone else spreads time over two or three clients.
      const picks = e.line === 'Corporate' ? [internal] : columns.filter(() => rand() > 0.45).map((c) => c.name).slice(0, 3);
      if (!picks.length) picks.push(columns[Math.floor(rand() * 4)].name);
      let left = total;
      picks.forEach((name, k) => {
        const h = k === picks.length - 1 ? left : Math.max(8, round((left * (0.3 + rand() * 0.4)) / 4) * 4);
        hours[name] = (hours[name] ?? 0) + h;
        left -= h;
      });
      return { ...e, monthGross, hours, total };
    });
  }

  /** A Tally trial balance whose debits equal its credits; balances carry from month to month. */
  async function tbWorkbook(month: string, i: number, people: Person[], balances: Map<string, number>): Promise<Uint8Array> {
    const growth = 1 + i * 0.03;
    const moves = new Map<string, { dr: number; cr: number }>();
    const move = (ledger: string, dr: number, cr: number) => {
      const m = moves.get(ledger) ?? { dr: 0, cr: 0 };
      moves.set(ledger, { dr: m.dr + dr, cr: m.cr + cr });
    };
    const salaryLedger: Record<string, string> = { TA: 'Salary - TA', BSS: 'Salary - BSS', RE: 'Salary - RE', Consulting: 'Salary - Consulting', Corporate: 'Salary - Corporate' };
    for (const person of people) move(salaryLedger[person.line], person.monthGross, 0);
    let profitBeforeTax = -people.reduce((s, person) => s + person.monthGross, 0);
    for (const h of heads) {
      for (const l of h.ledgers) {
        if (!l.base) continue;
        const amt = round(l.base * growth * (0.9 + rand() * 0.2));
        if (l.side === 'cr') {
          move(l.ledger, 0, amt);
          profitBeforeTax += amt;
        } else {
          move(l.ledger, amt, 0);
          profitBeforeTax -= amt;
        }
      }
    }
    const tax = Math.max(0, round(profitBeforeTax * 0.25));
    move('Provision for Income Tax', tax, 0);
    move('Income Tax Payable', 0, tax);
    move('Accumulated Depreciation', 0, moves.get('Depreciation')!.dr);
    // Everything else settles through the bank.
    let bankDr = 0;
    let bankCr = 0;
    for (const [ledger, m] of moves) {
      if (['Depreciation', 'Provision for Income Tax', 'Income Tax Payable', 'Accumulated Depreciation'].includes(ledger)) continue;
      bankDr += m.cr;
      bankCr += m.dr;
    }
    move('HDFC Bank Current A/c', bankDr, bankCr);

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Trial Balance');
    ws.addRow([`${company} Private Limited`]);
    ws.addRow(['4th Floor, Prestige Tech Park, Bengaluru']);
    ws.addRow(['Trial Balance']);
    ws.addRow([periodText(month)]);
    ws.addRow([]);
    ws.addRow(['Particulars', 'Opening', 'Transactions', '', 'Closing']);
    ws.addRow(['', 'Balance', 'Debit', 'Credit', 'Balance']);
    let tDr = 0;
    let tCr = 0;
    for (const h of heads) {
      for (const l of h.ledgers) {
        const m = moves.get(l.ledger) ?? { dr: 0, cr: 0 };
        const open = balances.get(l.ledger) ?? 0;
        const close = open + m.dr - m.cr;
        balances.set(l.ledger, close);
        tDr += m.dr;
        tCr += m.cr;
        ws.addRow([l.ledger, signed(open), m.dr, m.cr, signed(close)]);
      }
    }
    ws.addRow(['Grand Total', '', tDr, tCr, '']);
    return new Uint8Array(await wb.xlsx.writeBuffer());
  }

  /** An entomo "Cost-Centre TimeSheet Allocation" sheet for one month, named like APR'26. */
  async function timesheetWorkbook(month: string, people: Person[]): Promise<Uint8Array> {
    const [y, m] = month.split('-').map(Number);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(`${MON[m - 1].toUpperCase()}'${String(y).slice(2)}`);
    ws.addRow(['Employee ID', 'Employees Name ', 'Gross Earnings ', 'Timesheet Hours ', ...columns.map((c) => c.name)]);
    for (const person of people) ws.addRow([person.code, person.name, person.monthGross, person.total, ...columns.map((c) => person.hours[c.name] ?? null)]);
    return new Uint8Array(await wb.xlsx.writeBuffer());
  }

  /** Each client's usual share of the month's revenue; the month nudges it so the charts move. */
  const mix: Array<[string, number]> = [
    [c1, 0.31],
    [c2, 0.27],
    [c3, 0.24],
    [c4, 0.18],
  ];

  /**
   * A Zoho Books "Sales by Customer" export for one month, splitting the month's revenue across the
   * four clients so client revenue, EBITDA and profitability line up with the timesheet's staff cost.
   */
  function salesCsv(month: string, revenue: number): Uint8Array {
    const [, m] = month.split('-').map(Number);
    const weights = mix.map(([, share], k) => share * (1 + 0.08 * Math.sin(m * 1.7 + k * 2.1)));
    const sum = weights.reduce((s, w) => s + w, 0);
    let left = Math.round(revenue * 100) / 100;
    const out = ['Customer Name,Invoice Count,Sales,Sales With Tax'];
    mix.forEach(([name], k) => {
      const sales = k === mix.length - 1 ? left : Math.round(((revenue * weights[k]) / sum) * 100) / 100;
      left = Math.round((left - sales) * 100) / 100;
      out.push(`${name},${2 + ((m + k) % 4)},${sales.toFixed(2)},${(sales * 1.18).toFixed(2)}`);
    });
    return new TextEncoder().encode(out.join('\n') + '\n');
  }

  const notes = DEMO_NOTES.map((n) => ({ ...n, text: n.text.replace('{2}', c2).replace('{4}', c4) }));

  return { cfg, lines, employees, columns, heads, notes, monthPeople, tbWorkbook, timesheetWorkbook, salesCsv };
}

function periodText(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const yy = String(y).slice(2);
  return `1-${MON[m - 1]}-${yy} to ${last}-${MON[m - 1]}-${yy}`;
}

const signed = (n: number) => `${Math.abs(n).toFixed(2)} ${n < 0 ? 'Cr' : 'Dr'}`;
