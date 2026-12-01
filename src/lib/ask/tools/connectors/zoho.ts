import 'server-only';

import { zohoOrgForAsk, type ZohoAskOrg, type ZohoAskRefusal } from '@/db/repositories/integrations/ask-zoho';
import { isNotLicensed, listCustomers, listInvoices, type BooksContact, type BooksEdition, type BooksInvoice } from '@/lib/integrations/zoho/books';
import { listEmployees, listPayRuns } from '@/lib/integrations/zoho/payroll';
import { ZOHO_APP_LABEL } from '@/lib/integrations/zoho/wire';
import type { StaffAreaContext } from '../staff-areas';
import { numberArg, type AskTool } from '../types';
import { ageingOf, amountIn, findCompany, inr, maskId, maskText, periodOf, round2, stringArg, todayOf } from './finance-shared';

/**
 * ZOHO TOOLS — Ask VCFO reads Zoho Books, Invoice and Payroll (MEMORY-AND-AGENTS-PLAN Phase 3).
 * Read-only: each tool asks `zohoOrgForAsk` which organisation the caller may read (the firm's
 * books for firm-wide admins; a client's own organisation for staff who can reach that client),
 * then calls the read-only readers in `src/lib/integrations/zoho/`. No tool writes to Zoho.
 *
 * Every refusal is a result, never a throw: Zoho not connected, the sign-in needs renewing, the
 * client has no Zoho organisation mapped, or the role may not read it. Amounts are added up here
 * and arrive formatted. GSTINs are masked to their last four characters.
 */

const MODEL_ROWS = 10;
const CONTACT_PAGES = 5;
const PAYROLL_PAGES = 3;

const REFUSAL_MESSAGE: Record<ZohoAskRefusal, string> = {
  not_connected: 'Zoho is not connected. Connect it in Settings > Connections, then ask me again.',
  needs_reconnect: 'The Zoho sign-in has expired or was refused. Reconnect Zoho in Settings > Connections, then ask me again.',
  not_permitted: 'Only firm admins may read the firm’s own Zoho books; staff may read the Zoho organisation of a client they work on.',
  not_mapped: 'No Zoho organisation is matched to this yet. A firm admin matches it in Firm settings > Integrations > Match clients.',
  no_client: 'Name a client you work on.',
};

/** A refusal that a Zoho connection fixes names the connector, so the chat shows a Connect button. */
function refusal(status: ZohoAskRefusal) {
  const connect = status === 'not_connected' || status === 'needs_reconnect';
  return { error: status, message: REFUSAL_MESSAGE[status], ...(connect ? { connect: 'zoho' as const } : {}) };
}

function readFailed(error: unknown) {
  if (isNotLicensed(error)) return { error: 'not_licensed' as const, message: 'This Zoho product is not on the firm’s Zoho account, or the connection lacks its scope.' };
  console.warn('[ask-vcfo] zoho read failed', error instanceof Error ? error.message : error);
  return { error: 'zoho_unavailable' as const, message: 'Zoho did not answer. Try again in a minute.' };
}

const booksArg = (input: Record<string, unknown>): 'firm' | 'client' => (input.books === 'client' ? 'client' : 'firm');

/** Resolves the company argument and asks the repository which organisation to read. */
async function orgFor(
  { ctx, data }: StaffAreaContext,
  input: Record<string, unknown>,
  family: 'books' | 'payroll',
): Promise<{ ok: true; org: Extract<ZohoAskOrg, { status: 'ok' }>; company: string | null } | { ok: false; result: Record<string, unknown> }> {
  const company = stringArg(input, 'company');
  const engagement = company ? findCompany(data, company) : undefined;
  if (company && !engagement) return { ok: false, result: { error: 'no_match', message: `No client you work on matches "${company}".` } };
  const books = family === 'payroll' ? 'client' : booksArg(input);
  const org = await zohoOrgForAsk(ctx, { family, books, engagementId: engagement?.dbId ?? null });
  if (org.status !== 'ok') return { ok: false, result: refusal(org.status) };
  return { ok: true, org, company: engagement?.engagement.companyName ?? null };
}

function orgLabel(org: Extract<ZohoAskOrg, { status: 'ok' }>) {
  return { source: `Zoho ${ZOHO_APP_LABEL[org.app]}`, organisation: org.orgName, books: org.books };
}

/** Firm books asked about one client: its mapped customers, or a name match while none is mapped. */
function forClient(org: Extract<ZohoAskOrg, { status: 'ok' }>): { keep: (customerId: string, customerName?: string) => boolean; matchedBy: 'mapped customer' | 'name' | null } {
  if (org.books !== 'firm' || org.customerIds === null) return { keep: () => true, matchedBy: null };
  if (org.customerIds.length > 0) {
    const ids = new Set(org.customerIds);
    return { keep: (customerId) => ids.has(customerId), matchedBy: 'mapped customer' };
  }
  const name = (org.companyName ?? '').trim().toLowerCase();
  return { keep: (_id, customerName) => Boolean(name) && (customerName ?? '').toLowerCase().includes(name), matchedBy: 'name' };
}

const INVOICE_STATUSES = ['any', 'unpaid', 'overdue', 'paid', 'partially_paid', 'sent', 'draft', 'void'] as const;

function keepStatus(inv: BooksInvoice, status: string, today: string): boolean {
  const s = (inv.status ?? '').toLowerCase();
  if (status === 'any') return s !== 'void';
  if (status === 'unpaid') return Number(inv.balance) > 0 && s !== 'void' && s !== 'draft';
  if (status === 'overdue') return Number(inv.balance) > 0 && s !== 'void' && s !== 'draft' && (s === 'overdue' || Boolean(inv.due_date && inv.due_date < today));
  return s === status;
}

/** Rupees for an invoice amount: a foreign-currency invoice at its own exchange rate. */
function inrOf(inv: BooksInvoice, value: number): number {
  const code = inv.currency_code?.toUpperCase();
  const rate = Number(inv.exchange_rate);
  return code && code !== 'INR' && Number.isFinite(rate) && rate > 0 ? value * rate : value;
}

export const LIST_ZOHO_INVOICES_TOOL: AskTool<StaffAreaContext> = {
  definition: {
    name: 'listZohoInvoices',
    description:
      'Invoices from Zoho Books (or Zoho Invoice), read live and read-only. books "firm" (default) is the firm’s own books: what the firm billed a client; firm admins only. books "client" is the client’s own Zoho organisation; needs company. Filter by company, period (month "YYYY-MM", or from and to as YYYY-MM-DD; default the last 90 days) and status. Returns the count, total invoiced and outstanding in rupees, ageing buckets of the open balance, and the top invoices. Use for "what did we invoice Acme in October", "unpaid Zoho invoices", "Zoho ageing".',
    input_schema: {
      type: 'object',
      properties: {
        company: { type: 'string', description: 'A client company name or project id' },
        books: { type: 'string', enum: ['firm', 'client'], description: 'firm: the firm’s own books (default). client: the client’s own Zoho organisation' },
        month: { type: 'string', description: 'A calendar month, YYYY-MM' },
        from: { type: 'string', description: 'Start date, YYYY-MM-DD' },
        to: { type: 'string', description: 'End date, YYYY-MM-DD (default today)' },
        status: { type: 'string', enum: [...INVOICE_STATUSES], description: 'any (default, void left out), unpaid, overdue, paid, partially_paid, sent, draft, void' },
        limit: { type: 'integer', description: 'How many invoices to list, 1 to 20' },
      },
      required: [],
      additionalProperties: false,
    },
  },
  run: async (area, input) => {
    const now = area.data.now;
    const period = periodOf(input, now);
    if ('error' in period) return { error: 'bad_period', message: 'Give a month as YYYY-MM, or from and to as YYYY-MM-DD, at most 400 days apart.' };
    const status = INVOICE_STATUSES.includes(input.status as (typeof INVOICE_STATUSES)[number]) ? String(input.status) : 'any';
    try {
      const picked = await orgFor(area, input, 'books');
      if ('result' in picked) return picked.result;
      const { org, company } = picked;
      const today = todayOf(now);
      const client = forClient(org);
      const all = await listInvoices(org.conn, org.orgId, period.from, period.to, org.app as BooksEdition);
      const rows = all
        .filter((inv) => client.keep(inv.customer_id, inv.customer_name) && keepStatus(inv, status, today))
        .sort((a, b) => b.date.localeCompare(a.date));
      const billed = rows.filter((inv) => (inv.status ?? '').toLowerCase() !== 'draft');
      const invoiced = round2(billed.reduce((sum, inv) => sum + inrOf(inv, Number(inv.total) || 0), 0));
      const outstanding = round2(billed.reduce((sum, inv) => sum + inrOf(inv, Number(inv.balance) || 0), 0));
      const open = billed.filter((inv) => Number(inv.balance) > 0).map((inv) => ({ dueDate: inv.due_date || inv.date, amountInr: inrOf(inv, Number(inv.balance) || 0) }));
      const limit = numberArg(input, 'limit', MODEL_ROWS, 20);
      return {
        ...orgLabel(org),
        company,
        matchedBy: client.matchedBy,
        period,
        status,
        count: rows.length,
        totals: { invoiced: inr(invoiced), outstanding: inr(outstanding), invoicedValue: invoiced, outstandingValue: outstanding },
        ageing: ageingOf(open, today),
        top: rows.slice(0, limit).map((inv) => ({
          invoiceNumber: maskText(inv.invoice_number),
          customer: maskText(inv.customer_name),
          date: inv.date,
          dueDate: inv.due_date ?? null,
          status: inv.status,
          total: amountIn(Number(inv.total) || 0, inv.currency_code),
          balance: amountIn(Number(inv.balance) || 0, inv.currency_code),
          gstin: maskId(inv.gst_no),
        })),
        readAt: now.toISOString(),
      };
    } catch (error) {
      return readFailed(error);
    }
  },
};

function contactName(c: BooksContact): string {
  return c.company_name?.trim() || c.contact_name;
}

export const LIST_ZOHO_CONTACTS_TOOL: AskTool<StaffAreaContext> = {
  definition: {
    name: 'listZohoContacts',
    description:
      'Customers in Zoho Books (or Zoho Invoice), read live and read-only. books "firm" (default) lists the firm’s own customers (firm admins only); with company, only the customers matched to that client. books "client" lists the customers in the client’s own Zoho organisation; needs company. search narrows by name. Returns name, status, GST treatment and a masked GSTIN.',
    input_schema: {
      type: 'object',
      properties: {
        company: { type: 'string', description: 'A client company name or project id' },
        books: { type: 'string', enum: ['firm', 'client'], description: 'firm: the firm’s own books (default). client: the client’s own Zoho organisation' },
        search: { type: 'string', description: 'Part of a customer name' },
        limit: { type: 'integer', description: 'How many customers to list, 1 to 20' },
      },
      required: [],
      additionalProperties: false,
    },
  },
  run: async (area, input) => {
    try {
      const picked = await orgFor(area, input, 'books');
      if ('result' in picked) return picked.result;
      const { org, company } = picked;
      const client = forClient(org);
      const search = stringArg(input, 'search')?.toLowerCase() ?? null;
      const all = await listCustomers(org.conn, org.orgId, org.app as BooksEdition, CONTACT_PAGES);
      const rows = all
        .filter((c) => client.keep(c.contact_id, contactName(c)) && (!search || contactName(c).toLowerCase().includes(search) || c.contact_name.toLowerCase().includes(search)))
        .sort((a, b) => contactName(a).localeCompare(contactName(b)));
      const limit = numberArg(input, 'limit', MODEL_ROWS, 20);
      return {
        ...orgLabel(org),
        company,
        matchedBy: client.matchedBy,
        count: rows.length,
        /** Zoho was read up to this many pages of 200; a longer list is cut. */
        partial: all.length >= CONTACT_PAGES * 200,
        top: rows.slice(0, limit).map((c) => ({
          name: maskText(contactName(c)),
          contactName: maskText(c.contact_name),
          status: c.status ?? null,
          gstTreatment: c.gst_treatment ?? null,
          gstin: maskId(c.gst_no),
        })),
        readAt: area.data.now.toISOString(),
      };
    } catch (error) {
      return readFailed(error);
    }
  },
};

export const LIST_ZOHO_PAYROLL_TOOL: AskTool<StaffAreaContext> = {
  definition: {
    name: 'listZohoPayroll',
    description:
      'A client’s Zoho Payroll, read live and read-only: the employee count (active and in all), the recent pay runs with their period, pay date and status, and the first employees by name. Needs company; the client’s Payroll organisation must be matched in Firm settings > Integrations. No salaries, bank details or statutory numbers.',
    input_schema: {
      type: 'object',
      properties: {
        company: { type: 'string', description: 'A client company name or project id' },
        limit: { type: 'integer', description: 'How many pay runs and employees to list, 1 to 20' },
      },
      required: ['company'],
      additionalProperties: false,
    },
  },
  run: async (area, input) => {
    if (!stringArg(input, 'company')) return { error: 'no_client', message: REFUSAL_MESSAGE.no_client };
    try {
      const picked = await orgFor(area, input, 'payroll');
      if ('result' in picked) return picked.result;
      const { org, company } = picked;
      const [employees, runs] = await Promise.all([listEmployees(org.conn, org.orgId, PAYROLL_PAGES), listPayRuns(org.conn, org.orgId, PAYROLL_PAGES)]);
      const limit = numberArg(input, 'limit', MODEL_ROWS, 20);
      const active = employees.filter((e) => (e.employee_status ?? '').toLowerCase() === 'active').length;
      const sortedRuns = [...runs].sort((a, b) => (b.pay_date ?? b.pay_period_end_date ?? '').localeCompare(a.pay_date ?? a.pay_period_end_date ?? ''));
      return {
        ...orgLabel(org),
        company,
        employees: {
          count: employees.length,
          active,
          top: employees.slice(0, limit).map((e) => ({
            name: maskText([e.first_name, e.last_name].filter(Boolean).join(' ')) ?? 'Unnamed',
            employeeNumber: maskText(e.employee_number),
            status: e.employee_status ?? null,
          })),
        },
        payRuns: {
          count: runs.length,
          top: sortedRuns.slice(0, limit).map((r) => ({
            periodFrom: r.pay_period_start_date ?? null,
            periodTo: r.pay_period_end_date ?? null,
            payDate: r.pay_date ?? null,
            status: r.status,
            type: r.type ?? null,
          })),
        },
        readAt: area.data.now.toISOString(),
      };
    } catch (error) {
      return readFailed(error);
    }
  },
};

/** Keyed like `STAFF_AREA_TOOLS`, so the pipeline and the agent can spread it into that map. */
export const ZOHO_TOOLS: Record<string, AskTool<StaffAreaContext>> = {
  listZohoInvoices: LIST_ZOHO_INVOICES_TOOL,
  listZohoContacts: LIST_ZOHO_CONTACTS_TOOL,
  listZohoPayroll: LIST_ZOHO_PAYROLL_TOOL,
};
