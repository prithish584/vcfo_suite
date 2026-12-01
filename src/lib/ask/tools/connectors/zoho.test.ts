import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { AuthContext } from '@/auth/guards';

const zohoOrgForAsk = vi.fn();
const listInvoices = vi.fn();
const listCustomers = vi.fn();
const listEmployees = vi.fn();
const listPayRuns = vi.fn();

vi.mock('@/db/repositories/integrations/ask-zoho', () => ({ zohoOrgForAsk: (...a: unknown[]) => zohoOrgForAsk(...a) }));
vi.mock('@/lib/integrations/zoho/books', () => ({
  listInvoices: (...a: unknown[]) => listInvoices(...a),
  listCustomers: (...a: unknown[]) => listCustomers(...a),
  isNotLicensed: (e: unknown) => (e as { status?: number })?.status === 403,
}));
vi.mock('@/lib/integrations/zoho/payroll', () => ({
  listEmployees: (...a: unknown[]) => listEmployees(...a),
  listPayRuns: (...a: unknown[]) => listPayRuns(...a),
}));

const { ZOHO_TOOLS } = await import('./zoho');

const admin: AuthContext = { userId: 'a1', email: 'a@x.test', name: 'Admin', role: 'admin' };
const lead: AuthContext = { userId: 'l1', email: 'l@x.test', name: 'Lead', role: 'intern', internId: 'i-1' };
const acme = { dbId: 'eng-acme', engagement: { id: 'acme', slug: 'acme', companyName: 'Acme Private Limited', stage: 'Incorporation' }, state: {} };
const data = { engagements: [acme], filings: [], now: new Date('2026-11-29T06:00:00Z') } as never;
const conn = { apiDomain: 'https://www.zohoapis.in', dc: 'in', getAccessToken: async () => 't' };
const firmOrg = { status: 'ok', conn, app: 'books', orgId: 'org-firm', orgName: 'SBC Books', books: 'firm', customerIds: ['c-acme'], companyName: 'Acme Private Limited' };

const inv = (id: string, over: Record<string, unknown> = {}) => ({
  invoice_id: id,
  invoice_number: `INV-${id}`,
  customer_id: 'c-acme',
  customer_name: 'Acme Private Limited',
  date: '2026-10-10',
  due_date: '2026-10-25',
  status: 'sent',
  total: 10000,
  balance: 10000,
  gst_no: '29ABCDE1234F1Z5',
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('listZohoInvoices', () => {
  const run = (ctx: AuthContext, input: Record<string, unknown>) => ZOHO_TOOLS.listZohoInvoices!.run({ ctx, data }, input) as Promise<Record<string, unknown>>;

  it('reads the firm books for the month, keeps the mapped customer, adds up in code and masks the GSTIN', async () => {
    zohoOrgForAsk.mockResolvedValue(firmOrg);
    listInvoices.mockResolvedValue([
      inv('1'),
      inv('2', { balance: 0, status: 'paid', date: '2026-10-20' }),
      inv('3', { customer_id: 'c-other', customer_name: 'Other Ltd' }),
      inv('4', { status: 'void' }),
    ]);
    const out = await run(admin, { company: 'acme', month: '2026-10' });
    expect(zohoOrgForAsk).toHaveBeenCalledWith(admin, { family: 'books', books: 'firm', engagementId: 'eng-acme' });
    expect(listInvoices).toHaveBeenCalledWith(conn, 'org-firm', '2026-10-01', '2026-10-31', 'books');
    expect(out.count).toBe(2);
    expect(out.matchedBy).toBe('mapped customer');
    expect(out.totals).toMatchObject({ invoicedValue: 20000, outstandingValue: 10000 });
    const top = out.top as Array<Record<string, unknown>>;
    expect(top[0]!.invoiceNumber).toBe('INV-2');
    expect(top[0]!.gstin).toBe('XXXXXXXXXXXF1Z5');
    const ageing = out.ageing as { buckets: Array<{ label: string; value: number }> };
    expect(ageing.buckets.find((b) => b.label === '31–60 days')?.value).toBe(10000);
  });

  it('filters unpaid and overdue on the balance and the due date', async () => {
    zohoOrgForAsk.mockResolvedValue({ ...firmOrg, customerIds: null });
    listInvoices.mockResolvedValue([inv('1', { due_date: '2026-12-31' }), inv('2'), inv('3', { balance: 0, status: 'paid' }), inv('4', { status: 'draft' })]);
    const overdue = await run(admin, { status: 'overdue', from: '2026-09-01', to: '2026-11-29' });
    expect((overdue.top as Array<{ invoiceNumber: string }>).map((r) => r.invoiceNumber)).toEqual(['INV-2']);
    const unpaid = await run(admin, { status: 'unpaid', from: '2026-09-01' });
    expect(unpaid.count).toBe(2);
  });

  it('matches by name when no customer is mapped to the client yet', async () => {
    zohoOrgForAsk.mockResolvedValue({ ...firmOrg, customerIds: [] });
    listInvoices.mockResolvedValue([inv('1', { customer_id: 'x' }), inv('2', { customer_id: 'y', customer_name: 'Other Ltd' })]);
    const out = await run(admin, { company: 'acme' });
    expect(out.matchedBy).toBe('name');
    expect(out.count).toBe(1);
  });

  it('answers not connected, not permitted and no match without throwing or calling Zoho', async () => {
    zohoOrgForAsk.mockResolvedValue({ status: 'not_connected' });
    expect(await run(admin, {})).toMatchObject({ error: 'not_connected', connect: 'zoho', message: expect.stringContaining('Settings > Connections') });
    zohoOrgForAsk.mockResolvedValue({ status: 'needs_reconnect' });
    expect(await run(admin, {})).toMatchObject({ error: 'needs_reconnect', connect: 'zoho' });
    zohoOrgForAsk.mockResolvedValue({ status: 'not_permitted' });
    const refused = await run(lead, {});
    expect(refused).toMatchObject({ error: 'not_permitted' });
    expect(refused).not.toHaveProperty('connect');
    expect(await run(lead, { company: 'Nobody Ltd' })).toMatchObject({ error: 'no_match' });
    expect(await run(admin, { month: '2026-13' })).toMatchObject({ error: 'bad_period' });
    expect(listInvoices).not.toHaveBeenCalled();
  });

  it('turns a Zoho failure into a result', async () => {
    zohoOrgForAsk.mockResolvedValue(firmOrg);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    listInvoices.mockRejectedValue(Object.assign(new Error('refused'), { status: 403 }));
    expect(await run(admin, {})).toMatchObject({ error: 'not_licensed' });
    listInvoices.mockRejectedValue(new Error('timeout'));
    expect(await run(admin, {})).toMatchObject({ error: 'zoho_unavailable' });
    warn.mockRestore();
  });

  it('reads the client’s own books with books "client"', async () => {
    zohoOrgForAsk.mockResolvedValue({ ...firmOrg, books: 'client', app: 'invoice', orgId: 'org-acme', customerIds: null });
    listInvoices.mockResolvedValue([inv('1', { customer_id: 'z', customer_name: 'Their customer' })]);
    const out = await run(lead, { company: 'acme', books: 'client' });
    expect(zohoOrgForAsk).toHaveBeenCalledWith(lead, { family: 'books', books: 'client', engagementId: 'eng-acme' });
    expect(listInvoices.mock.calls[0]![4]).toBe('invoice');
    expect(out.count).toBe(1);
    expect(out.source).toBe('Zoho Invoice');
  });
});

describe('listZohoContacts', () => {
  it('lists the customers with masked GSTINs and narrows by search', async () => {
    zohoOrgForAsk.mockResolvedValue({ ...firmOrg, customerIds: null });
    listCustomers.mockResolvedValue([
      { contact_id: 'c1', contact_name: 'Ravi', company_name: 'Beta LLP', status: 'active', gst_no: '29ABCDE1234F1Z5', gst_treatment: 'business_gst' },
      { contact_id: 'c2', contact_name: 'Asha', company_name: 'Acme Private Limited', status: 'active' },
    ]);
    const out = (await ZOHO_TOOLS.listZohoContacts!.run({ ctx: admin, data }, { search: 'beta' })) as { count: number; top: Array<Record<string, unknown>> };
    expect(listCustomers).toHaveBeenCalledWith(conn, 'org-firm', 'books', 5);
    expect(out.count).toBe(1);
    expect(out.top[0]).toMatchObject({ name: 'Beta LLP', gstTreatment: 'business_gst' });
    expect(String(out.top[0]!.gstin)).not.toContain('ABCDE1234F');
  });
});

describe('listZohoPayroll', () => {
  it('needs a company, reads the client payroll organisation and returns counts and recent runs', async () => {
    expect(await ZOHO_TOOLS.listZohoPayroll!.run({ ctx: lead, data }, {})).toMatchObject({ error: 'no_client' });
    zohoOrgForAsk.mockResolvedValue({ ...firmOrg, books: 'client', app: 'payroll', orgId: 'pay-1', customerIds: null });
    listEmployees.mockResolvedValue([
      { employee_id: 'e1', first_name: 'Asha', last_name: 'K', employee_status: 'Active' },
      { employee_id: 'e2', first_name: 'Ravi', employee_status: 'Inactive' },
    ]);
    listPayRuns.mockResolvedValue([
      { payroll_run_id: 'r1', status: 'paid', pay_date: '2026-09-30' },
      { payroll_run_id: 'r2', status: 'approved', pay_date: '2026-10-31' },
    ]);
    const out = (await ZOHO_TOOLS.listZohoPayroll!.run({ ctx: lead, data }, { company: 'acme' })) as {
      employees: { count: number; active: number };
      payRuns: { top: Array<{ payDate: string }> };
    };
    expect(zohoOrgForAsk).toHaveBeenCalledWith(lead, { family: 'payroll', books: 'client', engagementId: 'eng-acme' });
    expect(out.employees).toMatchObject({ count: 2, active: 1 });
    expect(out.payRuns.top[0]!.payDate).toBe('2026-10-31');
  });
});
