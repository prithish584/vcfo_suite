/**
 * Three demo MIS books for showing how the MIS works (owner, 3 Dec 2026, for the 4 Dec meeting).
 *
 *   npm run db:seed                                       # the @vcfo.local logins, once
 *   node --conditions=react-server --import tsx scripts/seed-mis-demo-books.ts            # create
 *   node --conditions=react-server --import tsx scripts/seed-mis-demo-books.ts --remove   # delete all three
 *
 * Creates "Demo Northwind Advisory", "Demo Bluewave Technologies" and "Demo Crestline Logistics",
 * each with SBC's four service lines and the Corporate pool, a ledger map, fourteen employees, four
 * clients, and April to November 2026 trial balances, timesheets and client revenue run through the
 * same stage, apply and publish code the app uses (April to October published, November a draft).
 * Each book gets the trial look (MisSettings.dashboardStyle 'sbc') and hides the Profit Contribution
 * and Cost Structure views. The figures are invented. Real books are never read or changed, and
 * `--remove` deletes only these three books by name.
 *
 * The books are created by DEMO_ADMIN_EMAIL (default admin@vcfo.local), managed by DEMO_MANAGER_EMAIL
 * (default manager@vcfo.local), and DEMO_LEAD_EMAIL (default intern@vcfo.local) is put on the MIS team.
 */
import './load-env';

import { spawnSync } from 'node:child_process';
import ExcelJS from 'exceljs';
import { eq } from 'drizzle-orm';
import { db } from '../src/db/client';
import { misBooks, misMonths, profiles } from '../src/db/schema';
import type { AuthContext } from '../src/auth/guards';
import {
  applyUpload,
  createBook,
  createEmployee,
  createManualNote,
  getDraftMonth,
  mapTimesheetColumn,
  publishMonth,
  saveLedgerMap,
  saveReportHeads,
  saveServiceLines,
  stageSalesUpload,
  stageTbUpload,
  stageTimesheetUpload,
  systemAddMisTeamByEmail,
  updateBookSettings,
  updateMonthChecks,
} from '../src/db/repositories/mis';

/** The three books: name, random seed, size against the first, employee code prefix and clients. */
const BOOKS = [
  { DEMO_ORG: 'Demo Northwind Advisory', DEMO_SEED: '20260401', DEMO_SCALE: '1', DEMO_PFX: 'NW', DEMO_CLIENTS: 'Acme Retail,Globex Pharma,Initech Labs,Umbrella Logistics' },
  { DEMO_ORG: 'Demo Bluewave Technologies', DEMO_SEED: '20261111', DEMO_SCALE: '1.6', DEMO_PFX: 'BW', DEMO_CLIENTS: 'Orbit Fintech,Helios Energy,Nimbus Healthcare,Vertex Motors' },
  { DEMO_ORG: 'Demo Crestline Logistics', DEMO_SEED: '20267777', DEMO_SCALE: '0.7', DEMO_PFX: 'CL', DEMO_CLIENTS: 'Harbor Foods,Pinnacle Textiles,Sterling Hotels,Atlas Cargo' },
];
// Without DEMO_ORG the script runs itself once per book, so each book's figures are set up from a fresh start.
if (!process.env.DEMO_ORG) {
  for (const book of BOOKS) {
    const run = spawnSync(process.execPath, [...process.execArgv, process.argv[1], ...process.argv.slice(2)], { stdio: 'inherit', env: { ...process.env, ...book } });
    if (run.status !== 0) process.exit(run.status ?? 1);
  }
  process.exit(0);
}
const ORG = process.env.DEMO_ORG as string;
const SCALE = Number(process.env.DEMO_SCALE ?? 1);
const PFX = process.env.DEMO_PFX ?? 'NW';
const CLIENTS = (process.env.DEMO_CLIENTS ?? 'Acme Retail,Globex Pharma,Initech Labs,Umbrella Logistics').split(',');
const LEAD_EMAIL = process.env.DEMO_LEAD_EMAIL ?? 'intern@vcfo.local';
const ADMIN_EMAIL = process.env.DEMO_ADMIN_EMAIL ?? 'admin@vcfo.local';
const MANAGER_EMAIL = process.env.DEMO_MANAGER_EMAIL ?? 'manager@vcfo.local';
const MONTHS = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A small seeded random, so every run gives the same figures. */
let seed = Number(process.env.DEMO_SEED ?? 20260401);
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const round = (n: number) => Math.round(n);

/** SBC's four service lines and the Corporate pool, as in src/lib/mis/service-lines.ts. */
const LINES = [
  { code: 'BSS', name: 'Business Support Services', kind: 'line' as const, oh: 0.35 },
  { code: 'TA', name: 'Talent Acquisition', kind: 'line' as const, oh: 0.3 },
  { code: 'RE', name: 'Real Estate', kind: 'line' as const, oh: 0.15 },
  { code: 'Consulting', name: 'Consulting', kind: 'line' as const, oh: 0.2 },
  { code: 'Corporate', name: 'Corporate', kind: 'overhead_pool' as const, oh: 0 },
];

const EMPLOYEES = [
  { code: PFX + '001', name: 'Ananya Iyer', line: 'TA', sub: 'Tech hiring', gross: Math.round(145000 * SCALE) },
  { code: PFX + '002', name: 'Rohit Menon', line: 'TA', sub: 'Tech hiring', gross: Math.round(98000 * SCALE) },
  { code: PFX + '003', name: 'Sneha Kulkarni', line: 'TA', sub: 'Leadership', gross: Math.round(120000 * SCALE) },
  { code: PFX + '004', name: 'Vikram Shetty', line: 'BSS', sub: 'HR Ops', gross: Math.round(88000 * SCALE) },
  { code: PFX + '005', name: 'Priya Nair', line: 'BSS', sub: 'HR Ops', gross: Math.round(76000 * SCALE) },
  { code: PFX + '006', name: 'Karthik Reddy', line: 'BSS', sub: 'Payroll', gross: Math.round(92000 * SCALE) },
  { code: PFX + '007', name: 'Meera Joshi', line: 'BSS', sub: 'Payroll', gross: Math.round(68000 * SCALE) },
  { code: PFX + '008', name: 'Arjun Rao', line: 'Consulting', sub: 'Finance', gross: Math.round(185000 * SCALE) },
  { code: PFX + '009', name: 'Divya Pillai', line: 'Consulting', sub: 'Finance', gross: Math.round(132000 * SCALE) },
  { code: PFX + '010', name: 'Sameer Khan', line: 'Consulting', sub: 'Tax', gross: Math.round(110000 * SCALE) },
  { code: PFX + '011', name: 'Lakshmi Varma', line: 'Corporate', sub: 'Admin', gross: Math.round(72000 * SCALE) },
  { code: PFX + '012', name: 'Farhan Siddiqui', line: 'Corporate', sub: 'Finance team', gross: Math.round(95000 * SCALE) },
  { code: PFX + '013', name: 'Naveen Gowda', line: 'RE', sub: 'Leasing', gross: Math.round(104000 * SCALE) },
  { code: PFX + '014', name: 'Ritika Bansal', line: 'RE', sub: 'Transactions', gross: Math.round(89000 * SCALE) },
];

const COLUMNS = [
  { name: CLIENTS[0], kind: 'customer' as const },
  { name: CLIENTS[1], kind: 'customer' as const },
  { name: CLIENTS[2], kind: 'customer' as const },
  { name: CLIENTS[3], kind: 'customer' as const },
  { name: 'Northwind-Internal', kind: 'internal' as const },
  { name: 'Pre-Sales', kind: 'presales' as const },
];

/** Report heads and the Tally ledgers mapped to each. `side` is the side a month's entry falls on. */
type HeadSpec = { name: string; type: string; line: string | null; ledgers: Array<{ ledger: string; side: 'dr' | 'cr'; base: number }> };
const HEADS: HeadSpec[] = [
  { name: 'Revenue - TA', type: 'revenue', line: 'TA', ledgers: [{ ledger: 'Recruitment Fees', side: 'cr', base: Math.round(1250000 * SCALE) }] },
  { name: 'Revenue - BSS', type: 'revenue', line: 'BSS', ledgers: [{ ledger: 'HR Outsourcing Income', side: 'cr', base: Math.round(980000 * SCALE) }, { ledger: 'Payroll Processing Income', side: 'cr', base: Math.round(420000 * SCALE) }] },
  { name: 'Revenue - RE', type: 'revenue', line: 'RE', ledgers: [{ ledger: 'Property Advisory Fees', side: 'cr', base: Math.round(560000 * SCALE) }] },
  { name: 'Revenue - Consulting', type: 'revenue', line: 'Consulting', ledgers: [{ ledger: 'Consulting Fees', side: 'cr', base: Math.round(1150000 * SCALE) }] },
  { name: 'Salaries - TA', type: 'direct', line: 'TA', ledgers: [{ ledger: 'Salary - TA', side: 'dr', base: 0 }] },
  { name: 'Salaries - BSS', type: 'direct', line: 'BSS', ledgers: [{ ledger: 'Salary - BSS', side: 'dr', base: 0 }] },
  { name: 'Salaries - RE', type: 'direct', line: 'RE', ledgers: [{ ledger: 'Salary - RE', side: 'dr', base: 0 }] },
  { name: 'Salaries - Consulting', type: 'direct', line: 'Consulting', ledgers: [{ ledger: 'Salary - Consulting', side: 'dr', base: 0 }] },
  { name: 'Job Portal Costs', type: 'direct', line: 'TA', ledgers: [{ ledger: 'Naukri & LinkedIn Subscriptions', side: 'dr', base: Math.round(85000 * SCALE) }] },
  { name: 'Corporate Salaries', type: 'overhead', line: 'Corporate', ledgers: [{ ledger: 'Salary - Corporate', side: 'dr', base: 0 }] },
  { name: 'Rent', type: 'overhead', line: 'Corporate', ledgers: [{ ledger: 'Office Rent', side: 'dr', base: Math.round(210000 * SCALE) }] },
  { name: 'Software & IT', type: 'overhead', line: 'Corporate', ledgers: [{ ledger: 'Software Subscriptions', side: 'dr', base: Math.round(64000 * SCALE) }, { ledger: 'Internet Charges', side: 'dr', base: Math.round(12000 * SCALE) }] },
  { name: 'Travel', type: 'overhead', line: 'Corporate', ledgers: [{ ledger: 'Travelling Expenses', side: 'dr', base: Math.round(48000 * SCALE) }] },
  { name: 'Professional Fees', type: 'overhead', line: 'Corporate', ledgers: [{ ledger: 'Audit Fees', side: 'dr', base: Math.round(35000 * SCALE) }] },
  { name: 'Other Income', type: 'other_income', line: 'Corporate', ledgers: [{ ledger: 'Interest on FD', side: 'cr', base: Math.round(22000 * SCALE) }] },
  { name: 'Depreciation', type: 'depreciation', line: 'Corporate', ledgers: [{ ledger: 'Depreciation', side: 'dr', base: Math.round(38000 * SCALE) }] },
  { name: 'Finance Cost', type: 'interest', line: 'Corporate', ledgers: [{ ledger: 'Bank Charges & Interest', side: 'dr', base: Math.round(9000 * SCALE) }] },
  { name: 'Income Tax', type: 'tax', line: 'Corporate', ledgers: [{ ledger: 'Provision for Income Tax', side: 'dr', base: 0 }] },
  { name: 'Bank', type: 'cash', line: null, ledgers: [{ ledger: 'HDFC Bank Current A/c', side: 'dr', base: 0 }] },
  { name: 'Balance sheet', type: 'not_in_mis', line: null, ledgers: [{ ledger: 'Accumulated Depreciation', side: 'cr', base: 0 }, { ledger: 'Income Tax Payable', side: 'cr', base: 0 }] },
];

type Person = (typeof EMPLOYEES)[number] & { monthGross: number; hours: Record<string, number>; total: number };

function monthPeople(i: number): Person[] {
  return EMPLOYEES.map((e) => {
    const monthGross = round(e.gross * (1 + (i >= 3 ? 0.06 : 0)) * (0.98 + rand() * 0.04));
    const total = 160 + round(rand() * 24);
    const hours: Record<string, number> = {};
    // Corporate staff book internal time; everyone else spreads time over two or three clients.
    const picks = e.line === 'Corporate' ? ['Northwind-Internal'] : COLUMNS.filter(() => rand() > 0.45).map((c) => c.name).slice(0, 3);
    if (!picks.length) picks.push(COLUMNS[Math.floor(rand() * 4)].name);
    let left = total;
    picks.forEach((p, k) => {
      const h = k === picks.length - 1 ? left : Math.max(8, round((left * (0.3 + rand() * 0.4)) / 4) * 4);
      hours[p] = (hours[p] ?? 0) + h;
      left -= h;
    });
    return { ...e, monthGross, hours, total };
  });
}

function periodText(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const yy = String(y).slice(2);
  return `1-${MON[m - 1]}-${yy} to ${last}-${MON[m - 1]}-${yy}`;
}

const signed = (n: number) => `${Math.abs(n).toFixed(2)} ${n < 0 ? 'Cr' : 'Dr'}`;

/** A Tally trial balance whose debits equal its credits; balances carry from month to month. */
async function tbWorkbook(month: string, i: number, people: Person[], balances: Map<string, number>): Promise<Uint8Array> {
  const growth = 1 + i * 0.03;
  const moves = new Map<string, { dr: number; cr: number }>();
  const move = (ledger: string, dr: number, cr: number) => {
    const m = moves.get(ledger) ?? { dr: 0, cr: 0 };
    moves.set(ledger, { dr: m.dr + dr, cr: m.cr + cr });
  };
  const salaryLedger: Record<string, string> = { TA: 'Salary - TA', BSS: 'Salary - BSS', RE: 'Salary - RE', Consulting: 'Salary - Consulting', Corporate: 'Salary - Corporate' };
  for (const p of people) move(salaryLedger[p.line], p.monthGross, 0);
  let profitBeforeTax = -people.reduce((s, p) => s + p.monthGross, 0);
  for (const h of HEADS) {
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
  ws.addRow([ORG.replace(/^Demo /, '') + ' Private Limited']);
  ws.addRow(['4th Floor, Prestige Tech Park, Bengaluru']);
  ws.addRow(['Trial Balance']);
  ws.addRow([periodText(month)]);
  ws.addRow([]);
  ws.addRow(['Particulars', 'Opening', 'Transactions', '', 'Closing']);
  ws.addRow(['', 'Balance', 'Debit', 'Credit', 'Balance']);
  let tDr = 0;
  let tCr = 0;
  for (const h of HEADS) {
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
  ws.addRow(['Employee ID', 'Employees Name ', 'Gross Earnings ', 'Timesheet Hours ', ...COLUMNS.map((c) => c.name)]);
  for (const p of people) ws.addRow([p.code, p.name, p.monthGross, p.total, ...COLUMNS.map((c) => p.hours[c.name] ?? null)]);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

/** Each client's usual share of the month's revenue; the month nudges it so the charts move. */
const CLIENT_MIX: Record<string, number> = { [CLIENTS[0]]: 0.31, [CLIENTS[1]]: 0.27, [CLIENTS[2]]: 0.24, [CLIENTS[3]]: 0.18 };

/**
 * A Zoho Books "Sales by Customer" export for one month (Customer Name, Invoice Count, Sales, Sales
 * With Tax), splitting the month's revenue across the timesheet's four clients so client revenue,
 * EBITDA and profitability line up with the staff cost the timesheet gives each client.
 */
function salesCsv(month: string, revenue: number): Uint8Array {
  const [, m] = month.split('-').map(Number);
  const names = Object.keys(CLIENT_MIX);
  const weights = names.map((n, k) => CLIENT_MIX[n] * (1 + 0.08 * Math.sin(m * 1.7 + k * 2.1)));
  const sum = weights.reduce((s, w) => s + w, 0);
  let left = Math.round(revenue * 100) / 100;
  const lines = ['Customer Name,Invoice Count,Sales,Sales With Tax'];
  names.forEach((n, k) => {
    const sales = k === names.length - 1 ? left : Math.round((revenue * weights[k]) / sum * 100) / 100;
    left = Math.round((left - sales) * 100) / 100;
    lines.push(`${n},${2 + ((m + k) % 4)},${sales.toFixed(2)},${(sales * 1.18).toFixed(2)}`);
  });
  return new TextEncoder().encode(lines.join('\n') + '\n');
}

/** Stages and applies the month's client sales file, sized to the month's revenue in the trial balance. */
async function applySales(ctx: AuthContext, bookId: string, month: string): Promise<void> {
  const revenue = (await getDraftMonth(ctx, bookId, month)).snapshot.kpis.revenue;
  const sales = await stageSalesUpload(ctx, bookId, { fileName: `Northwind_Sales_by_Customer_${month}.csv`, bytes: salesCsv(month, revenue), month });
  await applyUpload(ctx, sales.upload.id);
}

async function staffCtx(email: string): Promise<AuthContext> {
  const [p] = await db.select().from(profiles).where(eq(profiles.email, email)).limit(1);
  if (!p) throw new Error(`${email} is missing. Run npm run db:seed first.`);
  return { userId: p.id, email: p.email, name: p.name ?? email, role: p.role as AuthContext['role'] };
}

async function main() {
  const [existing] = await db.select({ id: misBooks.id }).from(misBooks).where(eq(misBooks.orgName, ORG)).limit(1);
  if (process.argv.includes('--remove')) {
    if (existing) await db.delete(misBooks).where(eq(misBooks.id, existing.id));
    console.log(existing ? `Removed ${ORG}.` : `${ORG} does not exist.`);
    process.exit();
  }
  if (process.argv.includes('--add-sales')) {
    if (!existing) throw new Error(`${ORG} does not exist. Run without --add-sales first.`);
    const manager = await staffCtx(MANAGER_EMAIL);
    const published = await db.select({ month: misMonths.month, versionId: misMonths.publishedVersionId }).from(misMonths).where(eq(misMonths.bookId, existing.id));
    const isPublished = new Set(published.filter((r) => r.versionId).map((r) => String(r.month).slice(0, 7)));
    for (const month of MONTHS) {
      await applySales(manager, existing.id, month);
      // Publish again so the dashboard, exports and share link carry the client revenue.
      if (isPublished.has(month)) {
        const v = await publishMonth(manager, existing.id, month, 'Client revenue added');
        console.log(`  ${month}: client revenue added, published v${v.seq}`);
      } else {
        console.log(`  ${month}: client revenue added (draft)`);
      }
    }
    process.exit();
  }
  if (existing) {
    console.log(`${ORG} already exists. Run with --remove first to rebuild it, or --add-sales to add client revenue.`);
    process.exit();
  }

  const admin = await staffCtx(ADMIN_EMAIL);
  const manager = await staffCtx(MANAGER_EMAIL);

  const book = await createBook(admin, { orgName: ORG, managerUserId: manager.userId, firstMonth: '2026-04', currency: 'INR' });
  const lines = await saveServiceLines(admin, book.id, LINES.map((l, k) => ({ code: l.code, name: l.name, kind: l.kind, sort: k })));
  const lineId = new Map(lines.map((l) => [l.code, l.id]));
  await updateBookSettings(admin, book.id, {
    settings: {
      amountsIn: 'lakhs',
      closeDayTarget: 7,
      defaultOhAllocation: Object.fromEntries(LINES.filter((l) => l.oh).map((l) => [l.code, l.oh])),
      // The trial look and the views the owner took out (3 Dec 2026); real books keep the standard look.
      dashboardStyle: 'sbc',
      hiddenViews: { org: ['contribution', 'cost'] },
    },
  });
  const heads = await saveReportHeads(
    admin,
    book.id,
    HEADS.map((h, k) => ({ name: h.name, type: h.type as never, serviceLineId: h.line ? lineId.get(h.line)! : null, sort: k })),
  );
  const headId = new Map(heads.map((h) => [h.name, h.id]));
  await saveLedgerMap(admin, book.id, HEADS.flatMap((h) => h.ledgers.map((l) => ({ ledger: l.ledger, headId: headId.get(h.name)! }))));
  for (const e of EMPLOYEES) {
    await createEmployee(admin, book.id, { code: e.code, name: e.name, serviceLineId: lineId.get(e.line)!, subLine: e.sub, department: e.line, category: `${e.line} - ${e.sub}`, fromMonth: '2026-04' });
  }
  for (const c of COLUMNS) await mapTimesheetColumn(admin, book.id, { name: c.name, kind: c.kind, customerName: c.kind === 'customer' ? c.name : null });

  const balances = new Map<string, number>();
  for (const [i, month] of MONTHS.entries()) {
    const people = monthPeople(i);
    const tb = await stageTbUpload(manager, book.id, { fileName: `Northwind_TB_${month}.xlsx`, bytes: await tbWorkbook(month, i, people, balances), month });
    if (tb.unmappedLedgers?.length) throw new Error(`Unmapped ledgers in ${month}: ${tb.unmappedLedgers.join(', ')}`);
    await applyUpload(manager, tb.upload.id);
    const ts = await stageTimesheetUpload(manager, book.id, { fileName: `Cost-Centre_TimeSheet_${month}.xlsx`, bytes: await timesheetWorkbook(month, people), month });
    if (ts.newEmployees?.length || ts.newColumns?.length) throw new Error(`Timesheet ${month} did not match the master.`);
    await applyUpload(manager, ts.upload.id);
    await applySales(manager, book.id, month);

    // Type in Tally's net profit so the cross-check passes.
    const pat = (await getDraftMonth(manager, book.id, month)).snapshot.statement?.pat;
    if (typeof pat === 'number') await updateMonthChecks(manager, book.id, month, { tallyNetProfit: Math.round(pat * 100) / 100 });

    if (i >= MONTHS.length - 2) {
      await createManualNote(manager, book.id, month, { category: 'margin', flag: 'info', text: 'Advisory margin held steady as the ' + CLIENTS[1] + ' retainer renewed at the revised rate.' });
      await createManualNote(manager, book.id, month, { category: 'customers', flag: 'needs_decision', text: '' + CLIENTS[3] + ' hours are rising without a matching fee change; propose a scope review.' });
      await createManualNote(manager, book.id, month, { category: 'cash', flag: 'info', text: 'Collections were on time; the FD interest is shown under other income.' });
    }
    // Leave the latest month as an unpublished draft so the lead can try Update themselves.
    if (i < MONTHS.length - 1) {
      const v = await publishMonth(manager, book.id, month, i === 0 ? 'First close on VCFO' : '');
      console.log(`  ${month}: published v${v.seq}`);
    } else {
      console.log(`  ${month}: draft (files applied, not published)`);
    }
  }

  const member = await systemAddMisTeamByEmail(LEAD_EMAIL);
  console.log(`\n${ORG} is ready. ${member.email} (${member.role}) is on the MIS team.`);
  console.log(`Sign in as ${LEAD_EMAIL} and open /app/lead/mis.`);
  process.exit();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
