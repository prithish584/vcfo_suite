import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

/** Who may read which Zoho organisation from Ask, with the database and the connection mocked. */

vi.mock('server-only', () => ({}));

let results: unknown[][] = [];
function chain(): unknown {
  const c: Record<string, unknown> = { from: () => c, where: () => c, limit: () => c, then: (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(results.shift() ?? []).then(ok, bad) };
  return c;
}
vi.mock('@/db/client', () => ({ db: { select: () => chain() } }));

const systemFirmConnection = vi.fn();
const systemConnectionById = vi.fn();
vi.mock('./connections', () => ({
  systemFirmConnection: (...a: unknown[]) => systemFirmConnection(...a),
  systemConnectionById: (...a: unknown[]) => systemConnectionById(...a),
  connFor: (row: { id: string }) => ({ apiDomain: 'x', dc: 'in', getAccessToken: async () => `token-${row.id}` }),
}));
const mappedOrgForEngagement = vi.fn();
vi.mock('./hub', () => ({ mappedOrgForEngagement: (...a: unknown[]) => mappedOrgForEngagement(...a) }));
const assertEngagementAccess = vi.fn();
vi.mock('@/db/repositories/engagements', () => ({ assertEngagementAccess: (...a: unknown[]) => assertEngagementAccess(...a) }));

const { zohoOrgForAsk } = await import('./ask-zoho');

const admin: AuthContext = { userId: 'a1', email: 'a@x.test', name: 'A', role: 'admin' };
const manager: AuthContext = { userId: 'm1', email: 'm@x.test', name: 'M', role: 'manager' };
const client: AuthContext = { userId: 'c1', email: 'c@x.test', name: 'C', role: 'client' };
const live = { id: 'conn-1', status: 'active', revokedAt: null };

beforeEach(() => {
  vi.clearAllMocks();
  results = [];
  systemFirmConnection.mockResolvedValue(live);
  assertEngagementAccess.mockResolvedValue({ ok: true, dbId: 'eng-1', row: { companyName: 'Acme Private Limited' } });
});

describe('zohoOrgForAsk', () => {
  it('refuses clients before any read', async () => {
    expect(await zohoOrgForAsk(client, { family: 'books', books: 'client', engagementId: 'acme' })).toEqual({ status: 'not_permitted' });
    expect(systemFirmConnection).not.toHaveBeenCalled();
  });

  it('keeps the firm books for firm-wide admins', async () => {
    expect(await zohoOrgForAsk(manager, { family: 'books', books: 'firm' })).toEqual({ status: 'not_permitted' });
    expect(systemFirmConnection).not.toHaveBeenCalled();
  });

  it('answers not connected and needs reconnect', async () => {
    systemFirmConnection.mockResolvedValue(null);
    expect(await zohoOrgForAsk(admin, { family: 'books', books: 'firm' })).toEqual({ status: 'not_connected' });
    systemFirmConnection.mockResolvedValue({ ...live, status: 'error' });
    expect(await zohoOrgForAsk(admin, { family: 'books', books: 'firm' })).toEqual({ status: 'needs_reconnect' });
  });

  it('finds the firm org, prefers Books, and the customers mapped to the client', async () => {
    results = [
      [
        { app: 'invoice', externalId: 'org-inv', name: 'SBC Invoice' },
        { app: 'books', externalId: 'org-books', name: 'SBC Books' },
      ],
      [{ externalId: 'cust-1' }],
    ];
    const out = await zohoOrgForAsk(admin, { family: 'books', books: 'firm', engagementId: 'acme' });
    expect(out).toMatchObject({ status: 'ok', app: 'books', orgId: 'org-books', books: 'firm', customerIds: ['cust-1'], companyName: 'Acme Private Limited' });
    expect(assertEngagementAccess).toHaveBeenCalledWith(admin, 'acme');
  });

  it('answers not mapped when the firm org is not matched yet', async () => {
    results = [[]];
    expect(await zohoOrgForAsk(admin, { family: 'books', books: 'firm' })).toEqual({ status: 'not_mapped' });
  });

  it('reads a client’s own org through mappedOrgForEngagement, Books first then Invoice', async () => {
    mappedOrgForEngagement.mockResolvedValueOnce(null).mockResolvedValueOnce({ connectionId: 'conn-1', externalOrgId: 'org-acme', name: 'Acme Invoice' });
    const out = await zohoOrgForAsk(manager, { family: 'books', books: 'client', engagementId: 'acme' });
    expect(mappedOrgForEngagement.mock.calls.map((c) => c[2])).toEqual(['books', 'invoice']);
    expect(out).toMatchObject({ status: 'ok', app: 'invoice', orgId: 'org-acme', books: 'client', customerIds: null });
  });

  it('needs a client the person can reach for a client org or payroll', async () => {
    expect(await zohoOrgForAsk(manager, { family: 'payroll', books: 'client' })).toEqual({ status: 'no_client' });
    assertEngagementAccess.mockResolvedValue({ ok: false, dbId: 'eng-1', forbidden: true });
    expect(await zohoOrgForAsk(manager, { family: 'payroll', books: 'client', engagementId: 'acme' })).toEqual({ status: 'no_client' });
    expect(mappedOrgForEngagement).not.toHaveBeenCalled();
  });

  it('answers not mapped when the client has no payroll org', async () => {
    mappedOrgForEngagement.mockResolvedValue(null);
    expect(await zohoOrgForAsk(manager, { family: 'payroll', books: 'client', engagementId: 'acme' })).toEqual({ status: 'not_mapped' });
  });
});
