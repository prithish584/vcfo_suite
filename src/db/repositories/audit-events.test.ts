import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';

import type { AuthContext } from '@/auth/guards';

/**
 * audit_events (README table, ported RLS + product override):
 *   admin / super_admin — read all
 *   manager — owned/assigned engagements only; unscoped rows dropped
 *   intern  — actor_user_id = self OR assigned engagements
 *   client  — own engagements
 * Insert: any authenticated user; actor_user_id forced to the session user.
 */

type Call = { op: string; where?: SQL; values?: unknown };
const calls: Call[] = [];
let results: unknown[][] = [];
let insertThrows = false;

function chain(call: Call): unknown {
  const c: Record<string, unknown> = {
    from: () => c,
    orderBy: () => c,
    limit: () => c,
    where: (w: SQL) => {
      call.where = w;
      return c;
    },
    values: (v: unknown) => {
      call.values = v;
      if (insertThrows) return Promise.reject(new Error('db down'));
      return c;
    },
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
      Promise.resolve(results.shift() ?? []).then(res, rej),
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

vi.mock('@/db/client', () => ({
  db: { select: op('select'), insert: op('insert') },
}));

const listScopedEngagementIds = vi.fn();
vi.mock('@/db/repositories/engagements', () => ({
  listScopedEngagementIds: (...a: unknown[]) => listScopedEngagementIds(...a),
}));

const { auditChecklistItemPatch, recordAuditEvent, listAuditEvents } = await import('@/db/repositories/audit-events');

const dialect = new PgDialect();
const OWN = '11111111-1111-1111-1111-111111111101';
const OTHER = '22222222-2222-2222-2222-222222222202';

function ctx(role: AuthContext['role']): AuthContext {
  return {
    userId: `user-${role}`,
    email: `${role}@vcfo.local`,
    name: role,
    role,
    internId: role === 'intern' ? 'i1' : undefined,
    clientId: role === 'client' ? 'c1' : undefined,
  };
}

function where() {
  const w = calls.at(-1)?.where;
  return w ? dialect.sqlToQuery(w) : null;
}

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
  results = [];
  insertThrows = false;
  listScopedEngagementIds.mockResolvedValue([OWN]);
});

describe('listAuditEvents — firm-wide roles', () => {
  it.each(['admin', 'super_admin'] as const)('%s reads with no scope predicate', async (role) => {
    await listAuditEvents(ctx(role));
    expect(listScopedEngagementIds).not.toHaveBeenCalled();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.where).toBeUndefined();
  });

  it.each(['admin', 'super_admin'] as const)(
    '%s may filter to any engagement without a scope check',
    async (role) => {
      await listAuditEvents(ctx(role), { engagementId: OTHER });
      expect(listScopedEngagementIds).not.toHaveBeenCalled();
      expect(where()!.params).toEqual([OTHER]);
    },
  );
});

describe('listAuditEvents — manager and client', () => {
  it.each(['manager', 'client'] as const)('%s is limited to scoped engagements', async (role) => {
    await listAuditEvents(ctx(role));
    const q = where()!;
    expect(q.sql).toContain('"audit_events"."engagement_id" in');
    expect(q.sql).not.toContain('actor_user_id');
    expect(q.params[0]).toEqual(OWN);
    if (role === 'manager') expect(q.params).toEqual([OWN]);
    // A client also gets the client-visible action allowlist (client-audit.ts).
    else expect(q.params).toContain('checklist.%');
  });

  it.each(['manager', 'client'] as const)(
    '%s with no engagements gets [] and no query',
    async (role) => {
      listScopedEngagementIds.mockResolvedValue([]);
      expect(await listAuditEvents(ctx(role))).toEqual([]);
      expect(calls).toHaveLength(0);
    },
  );

  it.each(['manager', 'intern', 'client'] as const)(
    '%s asking for another firm’s engagement gets [] and no query',
    async (role) => {
      expect(await listAuditEvents(ctx(role), { engagementId: OTHER })).toEqual([]);
      expect(calls).toHaveLength(0);
    },
  );

  it('an in-scope engagement filter narrows to that engagement', async () => {
    await listAuditEvents(ctx('client'), { engagementId: OWN });
    expect(where()!.params[0]).toEqual(OWN);
  });

  it('a client never gets staff-only actions or metadata', async () => {
    await listAuditEvents(ctx('client'), { engagementId: OWN });
    const q = where()!;
    expect(q.sql).toContain(' like ');
    expect(q.params).toContain('board_resolution.finalize');
  });
});

describe('listAuditEvents — intern (Project Lead)', () => {
  it('sees own-actor rows OR assigned engagements', async () => {
    await listAuditEvents(ctx('intern'));
    const q = where()!;
    expect(q.sql).toContain('"audit_events"."actor_user_id" = $');
    expect(q.sql).toContain(' or ');
    expect(q.params).toEqual(['user-intern', OWN]);
  });

  it('with no assignments still sees only its own actor rows', async () => {
    listScopedEngagementIds.mockResolvedValue([]);
    await listAuditEvents(ctx('intern'));
    const q = where()!;
    expect(q.sql).not.toContain('engagement_id');
    expect(q.params).toEqual(['user-intern']);
  });
});

describe('recordAuditEvent', () => {
  it('forces actor id / role to the session user', async () => {
    await recordAuditEvent(ctx('client'), {
      engagementId: OWN,
      action: 'x',
      summary: 'y',
    });
    const v = calls[0]!.values as { actorUserId: string; actorRole: string; engagementId: string };
    expect(v.actorUserId).toBe('user-client');
    expect(v.actorRole).toBe('client');
    expect(v.engagementId).toBe(OWN);
  });

  it('never throws to the caller when the write fails', async () => {
    insertThrows = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(
      recordAuditEvent(ctx('manager'), { action: 'x', summary: 'y' }),
    ).resolves.toBeUndefined();
    warn.mockRestore();
  });
});

describe('auditChecklistItemPatch — name approval expiry (SA-02)', () => {
  const previous = { 'pre-5': { responses: { nameApprovalExpiryDate: '2026-11-21' } } };
  const inserts = () => calls.filter((c) => c.op === 'insert').map((c) => c.values as Record<string, unknown>);

  it('records the old value, the new value and the user for a changed expiry date', async () => {
    auditChecklistItemPatch(ctx('intern'), OWN, 'pre-5', { responses: { nameApprovalExpiryDate: '2026-11-30' } }, previous);
    await Promise.resolve();
    const [row] = inserts();
    expect(row).toMatchObject({
      actorUserId: 'user-intern',
      actorRole: 'intern',
      engagementId: OWN,
      action: 'checklist.name_expiry_change',
      metadata: { itemId: 'pre-5', fieldId: 'nameApprovalExpiryDate', oldValue: '2026-11-21', newValue: '2026-11-30' },
    });
  });

  it('records nothing when the date did not change or another field changed', async () => {
    auditChecklistItemPatch(ctx('intern'), OWN, 'pre-5', { responses: { nameApprovalExpiryDate: '2026-11-21' } }, previous);
    auditChecklistItemPatch(ctx('intern'), OWN, 'pre-5', { responses: { approvedCompanyName: 'Acme' } }, previous);
    await Promise.resolve();
    expect(inserts()).toEqual([]);
  });
});

describe('audit result and cursor (G-28)', () => {
  it('writes ok by default and the given result otherwise', async () => {
    await recordAuditEvent(ctx('manager'), { action: 'x', summary: 'y' });
    await recordAuditEvent(ctx('manager'), { action: 'x', summary: 'y', result: 'denied' });
    expect((calls[0]!.values as { result: string }).result).toBe('ok');
    expect((calls[1]!.values as { result: string }).result).toBe('denied');
  });

  it('pages on the millisecond and the id, still inside the scope', async () => {
    const before = new Date('2026-10-01T10:00:00.123Z');
    const beforeId = '33333333-3333-3333-3333-333333333303';
    await listAuditEvents(ctx('manager'), { before, beforeId });
    const q = where()!;
    expect(q.sql).toContain("date_trunc('milliseconds'");
    expect(q.params).toContain(OWN);
    expect(q.params).toContain(beforeId);
    expect(q.params).not.toContain(OTHER);
  });
});

describe('the box and the profile on every row (Zoho profiles, Z5)', () => {
  it('adds the box that let the request through and the profile', async () => {
    const c: AuthContext = {
      ...ctx('intern'),
      profile: { id: 'r-1', name: 'Project lead plus' },
      gate: { box: 'growth.edit', byBox: true },
    };
    await recordAuditEvent(c, { action: 'prospect.create', summary: 'Added a prospect', metadata: { prospectId: 'p-1' } });
    const insert = calls.find((x) => x.op === 'insert')!;
    expect((insert.values as { metadata: unknown }).metadata).toEqual({
      prospectId: 'p-1',
      access: { box: 'growth.edit', byBox: true, profileId: 'r-1', profile: 'Project lead plus' },
    });
  });

  it('leaves the metadata alone when the guard set neither', async () => {
    await recordAuditEvent(ctx('admin'), { action: 'x.y', summary: 'S', metadata: { a: 1 } });
    const insert = calls.find((x) => x.op === 'insert')!;
    expect((insert.values as { metadata: unknown }).metadata).toEqual({ a: 1 });
  });
});
