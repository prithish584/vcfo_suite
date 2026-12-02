import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/db/client', async () => (await import('./test-db')).dbModule);

const repo = await import('./share');
const { calls, resetDb, state } = await import('./test-db');

/** Opening a shared MIS: the link is the permission; a dead link or an unpublished month opens nothing. */

const TOKEN = 'abcdefghijklmnopqrstuvwxyz012345';
const VERSION = '22222222-2222-4222-8222-222222222222';
const link = (over: Record<string, unknown> = {}) => ({
  id: 'l1',
  bookId: 'b1',
  monthId: 'm1',
  token: TOKEN,
  expiresAt: new Date(Date.now() + 86_400_000),
  revokedAt: null,
  viewCount: 2,
  lastViewedAt: null,
  createdBy: null,
  createdAt: new Date(),
  ...over,
});

beforeEach(() => resetDb());

describe('systemOpenShareLink', () => {
  it('refuses a malformed token without touching the database', async () => {
    expect(await repo.systemOpenShareLink('short')).toBeNull();
    expect(await repo.systemOpenShareLink('has spaces in it and is long enough')).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('opens nothing for a revoked or expired link', async () => {
    state.results = [[link({ revokedAt: new Date() })]];
    expect(await repo.systemOpenShareLink(TOKEN)).toBeNull();
    state.results = [[link({ expiresAt: new Date(Date.now() - 1000) })]];
    expect(await repo.systemOpenShareLink(TOKEN)).toBeNull();
  });

  it('opens nothing when the month is no longer published', async () => {
    state.results = [[link()], [{ month: '2026-11-01', versionId: null, orgName: 'Acme' }]];
    expect(await repo.systemOpenShareLink(TOKEN)).toBeNull();
  });

  it('returns the month’s published version and logs the opening only when asked', async () => {
    const version = { id: VERSION, seq: 3, snapshot: { orgName: 'Acme', month: '2026-11' }, publishedAt: new Date('2026-12-01T10:00:00Z') };
    state.results = [[link()], [{ month: '2026-11-01', versionId: VERSION, orgName: 'Acme' }], [version]];
    expect(await repo.systemOpenShareLink(TOKEN)).toMatchObject({ orgName: 'Acme', month: '2026-11', seq: 3, snapshot: { month: '2026-11' } });
    expect(calls.some((c) => c.op === 'insert')).toBe(false);
    state.results = [[link()], [{ month: '2026-11-01', versionId: VERSION, orgName: 'Acme' }], [version], [], []];
    await repo.systemOpenShareLink(TOKEN, { log: true });
    expect(calls.filter((c) => c.op === 'insert')).toHaveLength(1);
  });
});
