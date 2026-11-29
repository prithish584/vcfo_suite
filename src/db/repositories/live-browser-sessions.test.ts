import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * B1: the two halves of "each live browser audit event is written once" that live behind the
 * seam. The session update is a compare-and-set, so a duplicated broker event sees no
 * transition; `recordAuditEventOnce` writes a keyed event only when its key is not there yet.
 */

let selects: unknown[][] = [];
let updates: unknown[][] = [];
const inserted: unknown[] = [];
const executed: unknown[] = [];

function chain(result: () => unknown[]): Record<string, unknown> {
  const c: Record<string, unknown> = {};
  for (const m of ['from', 'where', 'limit', 'set', 'orderBy']) c[m] = () => c;
  c.returning = () => Promise.resolve(result());
  c.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(result()).then(res, rej);
  return c;
}
const fakeDb = {
  select: () => chain(() => selects.shift() ?? []),
  update: () => chain(() => updates.shift() ?? []),
  insert: () => ({
    values: (v: unknown) => {
      inserted.push(v);
      return Promise.resolve();
    },
  }),
  execute: (q: unknown) => {
    executed.push(q);
    return Promise.resolve();
  },
  transaction: (fn: (tx: unknown) => unknown) => fn(fakeDb),
};
vi.mock('@/db/client', () => ({ db: fakeDb }));
vi.mock('@/db/repositories/engagements', () => ({ assertEngagementAccess: vi.fn(), listScopedEngagementIds: vi.fn() }));

const { systemApplySessionEventChange, systemEndSession } = await import('./live-browser-sessions');
const { recordAuditEventOnce } = await import('./audit-events');

const row = (status: string, gate: string | null = null) => ({ id: 's1', status, gate, readyAt: new Date(), viewers: [] });

beforeEach(() => {
  selects = [];
  updates = [];
  inserted.length = 0;
  executed.length = 0;
});

describe('systemApplySessionEventChange', () => {
  it('answers the row before and after a real transition', async () => {
    selects = [[row('running')]];
    updates = [[row('paused')]];
    const change = await systemApplySessionEventChange('s1', { status: 'paused' });
    expect(change?.before.status).toBe('running');
    expect(change?.after.status).toBe('paused');
  });
  it('reads again when another writer moved the row first, and then sees no transition', async () => {
    // Two copies of one pause: this one lost the compare-and-set, the row is already paused.
    selects = [[row('running')], [row('paused')]];
    updates = [[], [row('paused')]];
    const change = await systemApplySessionEventChange('s1', { status: 'paused' });
    expect(change?.before.status).toBe('paused');
    expect(change?.after.status).toBe('paused');
  });
  it('changes nothing on a closed session', async () => {
    selects = [[row('done')]];
    const change = await systemApplySessionEventChange('s1', { ended: 'error' });
    expect(change?.before).toBe(change?.after);
    expect(updates).toEqual([]);
  });
});

describe('systemEndSession', () => {
  it('answers the change only for the call that closed the session', async () => {
    selects = [[row('running')]];
    updates = [[row('cancelled')]];
    expect((await systemEndSession('s1', 'cancelled'))?.after.status).toBe('cancelled');
    selects = [[row('cancelled')]];
    expect(await systemEndSession('s1', 'cancelled')).toBeNull();
  });
});

describe('recordAuditEventOnce', () => {
  const ctx = { userId: 'u1', email: 'a@b.c', name: 'A', role: 'admin' as const };
  const input = { engagementId: '11111111-1111-1111-1111-111111111101', action: 'live_browser.end', summary: 'Ended', metadata: { sessionId: 's1' } };
  it('writes the row with its key under a lock when the key is new', async () => {
    selects = [[]];
    expect(await recordAuditEventOnce(ctx, input, 'live_browser:s1:end')).toBe(true);
    expect(executed).toHaveLength(1);
    expect(inserted).toEqual([expect.objectContaining({ actorUserId: 'u1', action: 'live_browser.end', metadata: { sessionId: 's1', dedupeKey: 'live_browser:s1:end' } })]);
  });
  it('writes nothing when the key is already there', async () => {
    selects = [[{ id: 'existing' }]];
    expect(await recordAuditEventOnce(ctx, input, 'live_browser:s1:end')).toBe(false);
    expect(inserted).toEqual([]);
  });
});
