import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

/**
 * MIS Sync from Zoho (zoho.ts): the book's Books organisation and the month's client revenue from
 * its invoices. The firm connection, its organisations and the Books reader are mocked.
 */

vi.mock('server-only', () => ({}));
vi.mock('@/db/client', async () => (await import('./test-db')).dbModule);
const putObject = vi.fn(async (..._a: unknown[]) => undefined);
vi.mock('@/storage/s3', () => ({ putObject: (...a: unknown[]) => putObject(...a) }));

const zoho = {
  configured: vi.fn(() => true),
  connection: vi.fn(async (): Promise<unknown> => ({ id: 'conn-1' })),
  orgs: vi.fn(async (): Promise<unknown[]> => [
    { app: 'books', externalOrgId: 'org-1', name: 'Client One Books' },
    { app: 'invoice', externalOrgId: 'org-2', name: 'Client Two Invoice' },
    { app: 'crm', externalOrgId: 'org-3', name: 'Firm CRM' },
  ]),
  listInvoices: vi.fn(async (..._a: unknown[]): Promise<unknown[]> => []),
};
vi.mock('@/db/repositories/integrations/connections', () => ({
  getFirmConnection: () => zoho.connection(),
  connFor: (row: unknown) => ({ row }),
}));
vi.mock('@/db/repositories/integrations/hub', () => ({ listFirmOrgs: () => zoho.orgs() }));
vi.mock('@/lib/integrations/zoho/oauth', async (orig) => ({ ...(await orig<object>()), zohoConfigured: () => zoho.configured() }));
vi.mock('@/lib/integrations/zoho/books', async (orig) => ({ ...(await orig<object>()), listInvoices: (...a: unknown[]) => zoho.listInvoices(...a) }));

const repo = await import('./index');
const { calls, resetDb, state } = await import('./test-db');
const { ZohoApiError } = await import('@/lib/integrations/zoho/client');

const BOOK = '11111111-1111-4111-8111-111111111111';
const UPLOAD = '66666666-6666-4666-8666-666666666666';
const ctx = (role: AuthContext['role']): AuthContext => ({ userId: `user-${role}`, email: 'x', name: 'X', role });
const book = (managerUserId: string, settings: Record<string, unknown> = {}) => ({
  id: BOOK,
  orgName: 'Client One',
  managerUserId,
  engagementId: null,
  currency: 'INR',
  firstMonth: null,
  settings,
  createdBy: null,
  createdAt: new Date(),
  updatedAt: new Date(),
});
const chosen = { zohoBooks: { orgId: 'org-1', name: 'Client One Books' } };
const octMonth = { id: 'm-oct', bookId: BOOK, month: '2026-10-01' };
const invoice = (over: Record<string, unknown>) => ({ invoice_id: 'i', invoice_number: 'INV', customer_id: 'c', customer_name: 'Client One', date: '2026-10-05', status: 'sent', total: 118, balance: 0, ...over });

beforeEach(() => {
  resetDb();
  putObject.mockClear();
  zoho.configured.mockReturnValue(true);
  zoho.connection.mockResolvedValue({ id: 'conn-1' });
  zoho.listInvoices.mockReset();
});

describe('getMisZoho', () => {
  it("lists the firm's Books organisations only, with the book's choice, for its manager", async () => {
    state.results = [[book('user-manager', chosen)]];
    const out = await repo.getMisZoho(ctx('manager'), BOOK);
    expect(out).toEqual({ configured: true, connected: true, orgId: 'org-1', orgName: 'Client One Books', orgs: [{ id: 'org-1', name: 'Client One Books' }], canChoose: true });
  });

  it('tells an editor the state but not that they may choose', async () => {
    state.results = [[book('someone-else')], [], [{ userId: 'user-intern' }]];
    const out = await repo.getMisZoho(ctx('intern'), BOOK);
    expect(out).toMatchObject({ canChoose: false, orgId: null, orgName: null });
  });

  it('has no organisations when the firm is not connected', async () => {
    zoho.connection.mockResolvedValue(null);
    zoho.configured.mockReturnValue(false);
    state.results = [[book('user-manager', chosen)]];
    const out = await repo.getMisZoho(ctx('manager'), BOOK);
    expect(out).toMatchObject({ configured: false, connected: false, orgs: [], orgId: 'org-1', orgName: 'Client One Books' });
  });

  it('reads as not found for a manager who does not hold the book', async () => {
    state.results = [[book('someone-else')], [], []];
    await expect(repo.getMisZoho(ctx('manager'), BOOK)).rejects.toMatchObject({ status: 404, code: 'not_found' });
  });
});

describe('setMisZohoOrg', () => {
  it("saves one of the firm's Books organisations in the book's settings", async () => {
    const after = book('user-manager', { amountsIn: 'lakhs', ...chosen });
    state.results = [[book('user-manager', { amountsIn: 'lakhs' })], [book('user-manager', { amountsIn: 'lakhs' })], [after]];
    const out = await repo.setMisZohoOrg(ctx('manager'), BOOK, 'org-1');
    const update = calls.find((c) => c.op === 'update')!.set as { settings: Record<string, unknown> };
    expect(update.settings).toEqual({ amountsIn: 'lakhs', zohoBooks: { orgId: 'org-1', name: 'Client One Books' } });
    expect(out).toMatchObject({ orgId: 'org-1', orgName: 'Client One Books', canChoose: true });
  });

  it('clears the choice with null', async () => {
    state.results = [[book('user-manager', chosen)], [book('user-manager', chosen)], [book('user-manager', {})]];
    const out = await repo.setMisZohoOrg(ctx('manager'), BOOK, null);
    const update = calls.find((c) => c.op === 'update')!.set as { settings: Record<string, unknown> };
    expect(JSON.parse(JSON.stringify(update.settings))).toEqual({});
    expect(out.orgId).toBeNull();
  });

  it('refuses an editor who does not manage the book', async () => {
    state.results = [[book('someone-else')], [], [{ userId: 'user-intern' }]];
    await expect(repo.setMisZohoOrg(ctx('intern'), BOOK, 'org-1')).rejects.toMatchObject({ status: 403, code: 'manager_only' });
    expect(calls.some((c) => c.op === 'update')).toBe(false);
  });

  it('refuses an organisation that is not a firm Books organisation, and any while not connected', async () => {
    state.results = [[book('user-manager')]];
    await expect(repo.setMisZohoOrg(ctx('manager'), BOOK, 'org-2')).rejects.toMatchObject({ status: 400, code: 'unknown_zoho_org' });
    zoho.connection.mockResolvedValue(null);
    state.results = [[book('user-manager')]];
    await expect(repo.setMisZohoOrg(ctx('manager'), BOOK, 'org-1')).rejects.toMatchObject({ status: 409, code: 'zoho_not_connected' });
  });
});

describe('syncMisSalesFromZoho', () => {
  it("stages the month's invoices as revenue per customer before tax, with the summary as a JSON file", async () => {
    zoho.listInvoices.mockResolvedValue([
      invoice({ customer_name: 'Client One', sub_total: 100, total: 118 }),
      invoice({ customer_name: 'Client One', sub_total: 50, total: 59 }),
      invoice({ customer_name: 'Client Two', sub_total: 300, total: 354 }),
      invoice({ customer_name: 'Client Two', sub_total: 999, status: 'void' }),
      invoice({ customer_name: 'Client Three', sub_total: 999, status: 'draft' }),
    ]);
    state.results = [[book('user-manager', chosen)], [octMonth], [{ id: UPLOAD, kind: 'sales', storageKey: `mis/${BOOK}/2026-10/${UPLOAD}.json` }]];
    const out = await repo.syncMisSalesFromZoho(ctx('manager'), BOOK, '2026-10');
    expect(zoho.listInvoices).toHaveBeenCalledWith({ row: { id: 'conn-1' } }, 'org-1', '2026-10-01', '2026-10-31', 'books');
    expect(out).toMatchObject({ month: '2026-10', upload: { id: UPLOAD } });
    const insert = calls.find((c) => c.op === 'insert')!.values as { kind: string; fileName: string; storageKey: string; stats: Record<string, unknown> };
    expect(insert.kind).toBe('sales');
    expect(insert.fileName).toBe('Zoho Books invoices Oct-26');
    expect(insert.storageKey).toMatch(new RegExp(`^mis/${BOOK}/2026-10/.+\\.json$`));
    expect(insert.stats).toMatchObject({
      rows: 3,
      revenueSource: 'zoho',
      source: 'zoho',
      total: 450,
      parties: [
        { name: 'Client Two', revenue: 300 },
        { name: 'Client One', revenue: 150 },
      ],
      warnings: ['2 draft or void invoices were left out.'],
    });
    const [, bytes, type] = putObject.mock.calls[0] as [string, Uint8Array, string];
    expect(type).toBe('application/json');
    const summary = JSON.parse(new TextDecoder().decode(bytes));
    expect(summary).toMatchObject({ orgId: 'org-1', month: '2026-10', invoices: 3, total: 450 });
    expect(summary.parties[1]).toEqual({ name: 'Client One', revenue: 150, invoices: 2 });
  });

  it('uses the total with a GST warning when Zoho sends no amount before tax, and converts a foreign invoice', async () => {
    zoho.listInvoices.mockResolvedValue([invoice({ total: 118 }), invoice({ customer_name: 'Client Abroad', currency_code: 'USD', exchange_rate: 80, sub_total: 10, total: 10 })]);
    state.results = [[book('user-manager', chosen)], [octMonth], [{ id: UPLOAD }]];
    await repo.syncMisSalesFromZoho(ctx('manager'), BOOK, '2026-10');
    const stats = (calls.find((c) => c.op === 'insert')!.values as { stats: { parties: unknown; warnings: string[] } }).stats;
    expect(stats.parties).toEqual([
      { name: 'Client Abroad', revenue: 800 },
      { name: 'Client One', revenue: 118 },
    ]);
    expect(stats.warnings.join(' ')).toMatch(/GST is included/);
    expect(stats.warnings.join(' ')).toMatch(/converted to INR/);
  });

  it('may be pressed by an editor of the book', async () => {
    zoho.listInvoices.mockResolvedValue([invoice({ sub_total: 10 })]);
    state.results = [[book('someone-else', chosen)], [], [{ userId: 'user-intern' }], [octMonth], [{ id: UPLOAD }]];
    await expect(repo.syncMisSalesFromZoho(ctx('intern'), BOOK, '2026-10')).resolves.toMatchObject({ month: '2026-10' });
  });

  it('refuses when Zoho is not set up or not connected, and when no organisation is chosen', async () => {
    zoho.configured.mockReturnValue(false);
    state.results = [[book('user-manager', chosen)]];
    await expect(repo.syncMisSalesFromZoho(ctx('manager'), BOOK, '2026-10')).rejects.toMatchObject({ status: 409, code: 'zoho_not_connected' });
    zoho.configured.mockReturnValue(true);
    zoho.connection.mockResolvedValue(null);
    state.results = [[book('user-manager', chosen)]];
    await expect(repo.syncMisSalesFromZoho(ctx('manager'), BOOK, '2026-10')).rejects.toMatchObject({ status: 409, code: 'zoho_not_connected' });
    zoho.connection.mockResolvedValue({ id: 'conn-1' });
    state.results = [[book('user-manager')]];
    await expect(repo.syncMisSalesFromZoho(ctx('manager'), BOOK, '2026-10')).rejects.toMatchObject({ status: 409, code: 'zoho_org_not_chosen' });
    expect(zoho.listInvoices).not.toHaveBeenCalled();
  });

  it('refuses a month with no invoice to count', async () => {
    zoho.listInvoices.mockResolvedValue([invoice({ status: 'draft', sub_total: 10 })]);
    state.results = [[book('user-manager', chosen)]];
    await expect(repo.syncMisSalesFromZoho(ctx('manager'), BOOK, '2026-10')).rejects.toMatchObject({ status: 400, code: 'no_rows' });
    expect(putObject).not.toHaveBeenCalled();
  });

  it('words a refused sign-in as reconnect, and any other Zoho failure as a failed read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    for (const [err, status, code] of [
      [Object.assign(new Error('refused'), { code: 'invalid_grant' }), 409, 'zoho_reconnect'],
      [new Error('zoho_token_unreadable'), 409, 'zoho_reconnect'],
      [new ZohoApiError('unauthorised', 401), 409, 'zoho_reconnect'],
      [new ZohoApiError('too many requests', 429), 502, 'zoho_read_failed'],
      [new Error('fetch failed'), 502, 'zoho_read_failed'],
    ] as const) {
      zoho.listInvoices.mockRejectedValueOnce(err);
      state.results = [[book('user-manager', chosen)]];
      await expect(repo.syncMisSalesFromZoho(ctx('manager'), BOOK, '2026-10')).rejects.toMatchObject({ status, code });
    }
  });
});

describe('syncMisFromZoho', () => {
  it('refuses the trial balance: Zoho Books gives apps none', async () => {
    state.results = [[book('user-manager', chosen)]];
    await expect(repo.syncMisFromZoho(ctx('manager'), BOOK, '2026-10', 'tb')).rejects.toMatchObject({ status: 409, code: 'zoho_tb_not_available' });
    expect(zoho.listInvoices).not.toHaveBeenCalled();
  });

  it('still reads as not found for the trial balance of a book the caller cannot see', async () => {
    state.results = [[book('someone-else')], [], []];
    await expect(repo.syncMisFromZoho(ctx('manager'), BOOK, '2026-10', 'tb')).rejects.toMatchObject({ status: 404 });
  });
});
