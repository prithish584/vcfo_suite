import { answerBlockSchema, type AnswerBlock, type AnswerBlockType, type BlockOf, type BlockTone } from '@/data/ask/blocks';
import { clip, compactObject, displayDay } from './define';

/**
 * The no-model cards for the Zoho and Tally read tools (`src/lib/ask/tools/connectors/zoho.ts`,
 * `tally.ts`). Amounts arrive formatted from the tool, which added them up in code; nothing here
 * does arithmetic beyond choosing which figure to show. `from-tools.ts` merges
 * `CONNECTOR_FINANCE_TEMPLATES` into `TOOL_TEMPLATES` and calls `connectorFinanceBlock`, and the
 * model's `ledger` block may name a ledger tool (`written.ts`).
 */
export const CONNECTOR_FINANCE_TEMPLATES: Readonly<Record<string, AnswerBlockType>> = {
  listZohoInvoices: 'ledger',
  getTallyLedgers: 'ledger',
  listZohoContacts: 'table',
  listZohoPayroll: 'table',
  listTallyVouchers: 'table',
  getTallyOutstanding: 'ledger',
};

type Raw = Record<string, unknown>;

const isObject = (value: unknown): value is Raw => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const rowsOf = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter(isObject) : []);
const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value.trim() : typeof value === 'number' ? String(value) : undefined);
const joined = (parts: ReadonlyArray<string | undefined>) => parts.filter(Boolean).join(' · ') || undefined;
const cell = (value: unknown) => clip(value, 120) ?? '—';

/** An ISO timestamp as the IST calendar day, "28 Nov 2026". */
function istDay(value: unknown): string | undefined {
  const t = typeof value === 'string' ? Date.parse(value) : NaN;
  if (!Number.isFinite(t)) return displayDay(value);
  return displayDay(new Date(t + 330 * 60_000).toISOString());
}

function withCount(title: string, shown: number, count: unknown): string {
  return typeof count === 'number' && count > shown ? `${title} (${shown} of ${count})` : title;
}

const INVOICE_TONE: Record<string, BlockTone> = { paid: 'ok', overdue: 'bad', partially_paid: 'warn', unpaid: 'warn', sent: 'prog', viewed: 'prog', draft: 'idle', void: 'idle' };

const statusWords = (value: unknown) => {
  const raw = text(value)?.replace(/[-_]+/g, ' ');
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : undefined;
};

/** Ageing or month buckets, when at least two carry an amount (the schema wants two to eight). */
function bucketsOf(value: unknown): BlockOf<'ledger'>['buckets'] {
  const buckets = rowsOf(value)
    .map((b) => ({ label: clip(b.label, 24), amount: clip(b.amount, 32), value: typeof b.value === 'number' && b.value >= 0 ? b.value : null }))
    .filter((b): b is { label: string; amount: string; value: number } => Boolean(b.label && b.amount) && b.value !== null)
    .slice(0, 8);
  return buckets.length >= 2 && buckets.some((b) => b.value > 0) ? buckets : undefined;
}

function zohoInvoicesLedger(result: Raw): BlockOf<'ledger'> | null {
  const top = rowsOf(result.top);
  if (top.length === 0) return null;
  const open = result.status === 'unpaid' || result.status === 'overdue';
  const totals = isObject(result.totals) ? result.totals : {};
  const rows = top.slice(0, 15).map((inv) => {
    const status = text(inv.status)?.toLowerCase();
    const label = clip(joined([text(inv.invoiceNumber), text(inv.customer)]), 120) ?? 'Invoice';
    return compactObject({
      label,
      amount: clip(open ? inv.balance : inv.total, 32) ?? '—',
      sub: clip(joined([displayDay(inv.date), statusWords(inv.status), !open && text(inv.balance) && status !== 'paid' ? `due ${text(inv.balance)}` : undefined]), 80),
      tone: status ? INVOICE_TONE[status] : undefined,
    });
  });
  const name = text(result.company) ?? text(result.organisation);
  return compactObject({
    type: 'ledger' as const,
    title: clip(withCount(joined([text(result.source) ?? 'Zoho', name]) ?? 'Zoho invoices', rows.length, result.count), 80),
    rows,
    total: clip(open ? totals.outstanding : totals.invoiced, 32) ? { label: open ? 'Outstanding' : 'Invoiced', amount: clip(open ? totals.outstanding : totals.invoiced, 32)! } : undefined,
    buckets: isObject(result.ageing) ? bucketsOf(result.ageing.buckets) : undefined,
  });
}

function tallyLedger(result: Raw): BlockOf<'ledger'> | null {
  const top = rowsOf(result.top);
  if (top.length === 0) return null;
  const totals = isObject(result.totals) ? result.totals : {};
  const rows = top.slice(0, 15).map((p) =>
    compactObject({
      label: clip(p.party, 120) ?? 'Party',
      amount: clip(p.sales, 32) ?? '—',
      sub: clip(joined([text(p.receipts) ? `Receipts ${text(p.receipts)}` : undefined, typeof p.vouchers === 'number' ? `${p.vouchers} voucher${p.vouchers === 1 ? '' : 's'}` : undefined]), 80),
    }),
  );
  const synced = istDay(result.syncedAt);
  return compactObject({
    type: 'ledger' as const,
    title: clip(withCount(joined(['Tally ledgers', synced ? `synced ${synced}` : undefined])!, rows.length, result.count), 80),
    rows,
    total: clip(totals.sales, 32) ? { label: 'Sales', amount: clip(totals.sales, 32)! } : undefined,
    buckets: bucketsOf(result.salesByMonth),
  });
}

/** What parties still owe from the synced Tally vouchers (ask-general 4.8), with the ageing bars. */
function tallyOutstandingLedger(result: Raw): BlockOf<'ledger'> | null {
  const top = rowsOf(result.parties);
  if (top.length === 0) return null;
  const totals = isObject(result.totals) ? result.totals : {};
  const rows = top.slice(0, 15).map((p) =>
    compactObject({
      label: clip(p.party, 120) ?? 'Party',
      amount: clip(p.outstanding, 32) ?? '—',
      tone: typeof p.overdueValue === 'number' && p.overdueValue > 0 ? ('bad' as const) : undefined,
      sub: clip(
        joined([
          typeof p.overdueValue === 'number' && p.overdueValue > 0 ? `Overdue ${text(p.overdue)}` : undefined,
          typeof p.oldestDaysOverdue === 'number' && p.oldestDaysOverdue > 0 ? `oldest ${p.oldestDaysOverdue} days` : undefined,
        ]),
        80,
      ),
    }),
  );
  const synced = istDay(result.syncedAt);
  return compactObject({
    type: 'ledger' as const,
    title: clip(withCount(joined(['Tally outstanding', synced ? `synced ${synced}` : undefined])!, rows.length, result.count), 80),
    rows,
    total: clip(totals.outstanding, 32) ? { label: 'Outstanding', amount: clip(totals.outstanding, 32)! } : undefined,
    buckets: bucketsOf(result.ageing),
  });
}

function table(title: string, columns: string[], rows: string[][], numeric?: number[]): BlockOf<'table'> | null {
  if (rows.length === 0) return null;
  return compactObject({ type: 'table' as const, title: clip(title, 80), columns, rows: rows.slice(0, 20), numeric });
}

function zohoContactsTable(result: Raw): BlockOf<'table'> | null {
  const top = rowsOf(result.top);
  const name = text(result.company) ?? text(result.organisation);
  return table(
    withCount(joined(['Zoho customers', name]) ?? 'Zoho customers', Math.min(top.length, 20), result.count),
    ['Customer', 'Status', 'GST treatment', 'GSTIN'],
    top.map((c) => [cell(c.name), cell(statusWords(c.status)), cell(statusWords(c.gstTreatment)), cell(c.gstin)]),
  );
}

function zohoPayrollTable(result: Raw): BlockOf<'table'> | null {
  const runs = isObject(result.payRuns) ? rowsOf(result.payRuns.top) : [];
  const employees = isObject(result.employees) ? result.employees : {};
  const people = typeof employees.count === 'number' ? `${employees.count} employees${typeof employees.active === 'number' ? `, ${employees.active} active` : ''}` : undefined;
  return table(
    joined(['Zoho Payroll', text(result.company), people]) ?? 'Zoho Payroll',
    ['Period', 'Pay date', 'Status', 'Type'],
    runs.map((r) => [cell([displayDay(r.periodFrom), displayDay(r.periodTo)].filter(Boolean).join(' to ')), cell(displayDay(r.payDate)), cell(statusWords(r.status)), cell(statusWords(r.type))]),
  );
}

function tallyVouchersTable(result: Raw): BlockOf<'table'> | null {
  const top = rowsOf(result.top);
  const synced = istDay(result.syncedAt);
  return table(
    withCount(joined(['Tally vouchers', synced ? `synced ${synced}` : undefined])!, Math.min(top.length, 20), result.count),
    ['Date', 'Voucher', 'Party', 'Kind', 'Amount', 'Approval'],
    top.map((v) => [cell(displayDay(v.date)), cell(v.voucherNo), cell(v.party), cell(v.kind === 'receipt' ? 'Receipt' : 'Sales'), cell(v.amount), cell(statusWords(v.approval))]),
    [4],
  );
}

const BUILDERS: Record<string, (result: Raw) => AnswerBlock | null> = {
  listZohoInvoices: zohoInvoicesLedger,
  getTallyLedgers: tallyLedger,
  listZohoContacts: zohoContactsTable,
  listZohoPayroll: zohoPayrollTable,
  listTallyVouchers: tallyVouchersTable,
  getTallyOutstanding: tallyOutstandingLedger,
};

/**
 * The card for one Zoho or Tally tool result, checked against the block schema. Null for any
 * other tool, for an error result ("not connected", "no sync"), or when there is nothing to draw.
 */
export function connectorFinanceBlock(toolName: string, result: unknown): AnswerBlock | null {
  const build = BUILDERS[toolName];
  if (!build || !isObject(result) || 'error' in result) return null;
  const block = build(result);
  if (!block) return null;
  const checked = answerBlockSchema.safeParse(block);
  return checked.success ? checked.data : null;
}
