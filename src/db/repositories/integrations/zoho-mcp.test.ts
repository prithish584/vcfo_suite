import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

/**
 * Zoho MCP keys (ask-general 4.6): the URL and key are sealed with the credentials cipher before
 * they reach the row, the status read carries no secret, the plain values come back only through
 * readZohoMcpSecrets, any staff role may connect, and a client is refused before any query.
 */

vi.mock('server-only', () => ({}));

type Call = { op: string; set?: unknown; values?: unknown };
const calls: Call[] = [];
let results: unknown[][] = [];

function chain(call: Call): unknown {
  const c: Record<string, unknown> = {
    from: () => c,
    orderBy: () => c,
    limit: () => c,
    returning: () => c,
    where: () => c,
    set: (s: unknown) => {
      call.set = s;
      return c;
    },
    values: (v: unknown) => {
      call.values = v;
      return c;
    },
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(results.shift() ?? []).then(res, rej),
  };
  return c;
}
function op(name: string) {
  return () => {
    const call: Call = { op: name };
    calls.push(call);
    return chain(call);
  };
}
const dbStub = { select: op('select'), insert: op('insert'), update: op('update'), delete: op('delete'), transaction: async (fn: (tx: unknown) => unknown) => fn(dbStub) };
vi.mock('@/db/client', () => ({ db: dbStub }));
const recordAuditEvent = vi.fn(async (..._a: unknown[]) => undefined);
vi.mock('@/db/repositories/audit-events', () => ({ recordAuditEvent: (...a: unknown[]) => recordAuditEvent(...a) }));

process.env.CREDENTIALS_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
const repo = await import('./zoho-mcp');

const ctx = (role: AuthContext['role']): AuthContext => ({ userId: `user-${role}`, email: `${role}@vcfo.local`, name: role, role });
const URL_WITH_KEY = 'https://books-123.zohomcp.in/mcp/abc-secret-path/message';
const KEY = 'zk-very-secret';

beforeEach(() => {
  calls.length = 0;
  results = [];
  recordAuditEvent.mockClear();
});

/** Saves once and hands back the inserted row as the database would. */
async function saved(role: AuthContext['role'] = 'intern') {
  await repo.saveZohoMcpConnection(ctx(role), { url: URL_WITH_KEY, key: KEY });
  const insert = calls.find((c) => c.op === 'insert')!;
  return insert.values as Record<string, unknown>;
}

describe('saveZohoMcpConnection', () => {
  it('stores the URL and key encrypted at rest, never in plain text', async () => {
    const row = await saved();
    expect(row.provider).toBe('zoho_mcp');
    expect(String(row.refreshTokenEnc)).toMatch(/^v1:/);
    const stored = JSON.stringify(row);
    expect(stored).not.toContain('abc-secret-path');
    expect(stored).not.toContain(KEY);
    expect(row.accountsServer).toBe('https://books-123.zohomcp.in');
    expect(row.connectedBy).toBe('user-intern');
  });

  it('retires the previous connection and audits who connected', async () => {
    await saved('manager');
    expect(calls.map((c) => c.op)).toEqual(['update', 'insert']);
    expect(calls[0]!.set).toMatchObject({ status: 'revoked' });
    expect(recordAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-manager' }), expect.objectContaining({ action: 'integration.zoho_mcp.connected' }));
    expect(JSON.stringify(recordAuditEvent.mock.calls)).not.toContain('abc-secret-path');
  });

  it('refuses a client before any query, and refuses a URL that is not https', async () => {
    await expect(repo.saveZohoMcpConnection(ctx('client'), { url: URL_WITH_KEY })).rejects.toMatchObject({ status: 403 });
    await expect(repo.saveZohoMcpConnection(ctx('admin'), { url: 'http://zoho.example/mcp' })).rejects.toMatchObject({ status: 400 });
    await expect(repo.saveZohoMcpConnection(ctx('admin'), { url: 'not a url' })).rejects.toMatchObject({ status: 400 });
    expect(calls).toEqual([]);
  });
});

describe('reading it back', () => {
  it('gives the plain URL and key only through readZohoMcpSecrets, server-side', async () => {
    const row = await saved();
    calls.length = 0;
    results = [[{ ...row, connectedAt: new Date('2026-12-01T09:00:00Z'), lastUsedAt: null, lastError: null, revokedAt: null }]];
    expect(await repo.readZohoMcpSecrets(ctx('intern'))).toEqual({ connectionId: row.id, url: URL_WITH_KEY, key: KEY });
  });

  it('cannot be read onto another row: the cipher is bound to the row id', async () => {
    const row = await saved();
    results = [[{ ...row, id: 'another-row', connectedAt: new Date() }]];
    expect(await repo.readZohoMcpSecrets(ctx('admin'))).toBeNull();
  });

  it('status carries the host and dates, never the secret', async () => {
    const row = await saved();
    results = [[{ ...row, connectedAt: new Date('2026-12-01T09:00:00Z'), lastUsedAt: new Date('2026-12-01T10:00:00Z'), lastError: null }]];
    const status = await repo.getZohoMcpStatus(ctx('manager'));
    expect(status).toEqual({ connected: true, host: 'books-123.zohomcp.in', connectedAt: '2026-12-01T09:00:00.000Z', lastUsed: '2026-12-01T10:00:00.000Z', lastError: null });
    expect(JSON.stringify(status)).not.toContain(KEY);
  });

  it('says not connected when there is no live row, and refuses a client', async () => {
    expect(await repo.getZohoMcpStatus(ctx('admin'))).toMatchObject({ connected: false });
    expect(await repo.readZohoMcpSecrets(ctx('admin'))).toBeNull();
    await expect(repo.readZohoMcpSecrets(ctx('client'))).rejects.toMatchObject({ status: 403 });
  });
});

describe('disconnectZohoMcp', () => {
  it('revokes the live row and audits it', async () => {
    results = [[{ id: 'row-1' }]];
    expect(await repo.disconnectZohoMcp(ctx('intern'))).toEqual({ disconnected: true });
    expect(calls.at(-1)).toMatchObject({ op: 'update', set: expect.objectContaining({ status: 'revoked' }) });
    expect(recordAuditEvent).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'integration.zoho_mcp.disconnected' }));
  });
});
