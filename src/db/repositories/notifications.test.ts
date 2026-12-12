import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';

import type { AuthContext } from '@/auth/guards';

/**
 * Notifications are per-user (Path A: `user_id = ctx.userId`), for every role —
 * admin included. Nobody reads, marks, dismisses or restores another user's
 * bell. Only admin / manager may *create* a row for someone else; every other
 * create is forced back to the caller.
 */

type Call = { op: string; where?: SQL; values?: unknown; set?: unknown };
const calls: Call[] = [];
let results: unknown[][] = [];

function chain(call: Call): unknown {
  const c: Record<string, unknown> = {
    from: () => c,
    leftJoin: () => c,
    innerJoin: () => c,
    orderBy: () => c,
    limit: () => c,
    returning: () => c,
    where: (w: SQL) => {
      call.where = w;
      return c;
    },
    values: (v: unknown) => {
      call.values = v;
      return c;
    },
    set: (s: unknown) => {
      call.set = s;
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
  db: { select: op('select'), insert: op('insert'), update: op('update'), delete: op('delete') },
}));

const repo = await import('@/db/repositories/notifications');

const dialect = new PgDialect();
function rendered(call: Call | undefined) {
  if (!call?.where) throw new Error('no WHERE captured');
  return dialect.sqlToQuery(call.where);
}

const ROLES: AuthContext['role'][] = ['super_admin', 'admin', 'manager', 'intern', 'client'];
const OTHER_USER = 'user-someone-else';

function ctx(role: AuthContext['role']): AuthContext {
  return { userId: `user-${role}`, email: `${role}@vcfo.local`, name: role, role };
}

function row(userId: string, id = 'n-1') {
  return {
    id,
    userId,
    title: 'Hello',
    description: JSON.stringify({ body: 'b', kind: 'checklist.deliver' }),
    status: 'unread',
    createdAt: new Date('2026-09-01T00:00:00Z'),
    dismissedAt: null,
  };
}

const notif = {
  kind: 'checklist.deliver' as const,
  title: 'T',
  body: 'B',
  engagementId: 'e1',
  companyName: 'Acme',
  href: '#',
};

beforeEach(() => {
  calls.length = 0;
  results = [];
});

describe('reads are self-scoped for every role', () => {
  it.each(ROLES)('%s inbox filters on own user_id and hides dismissed', async (role) => {
    await repo.listNotifications(ctx(role));
    const q = rendered(calls[0]);
    expect(q.sql).toContain('"notifications"."user_id" = $');
    expect(q.sql).toContain('"notifications"."dismissed_at" is null');
    expect(q.params).toContain(`user-${role}`);
    expect(q.params).not.toContain(OTHER_USER);
  });

  it.each(ROLES)('%s history is still self-scoped', async (role) => {
    await repo.listNotifications(ctx(role), { includeDismissed: true });
    const q = rendered(calls[0]);
    expect(q.sql).toContain('"notifications"."user_id" = $');
    expect(q.sql).not.toContain('dismissed_at');
    expect(q.params).toEqual([`user-${role}`]);
  });

  it.each(ROLES)('%s inbox head is self-scoped', async (role) => {
    results = [[{ id: 'n-2', status: 'unread' }, { id: 'n-1', status: 'read' }]];
    const head = await repo.getNotificationInboxHead(ctx(role));
    expect(head).toEqual({ latestId: 'n-2', unreadCount: 1, count: 2 });
    expect(rendered(calls[0]).params).toContain(`user-${role}`);
  });
});

describe('create', () => {
  it.each(['super_admin', 'admin', 'manager'] as const)('%s may target another user', async (role) => {
    results = [[row(OTHER_USER)]];
    await repo.createNotification(ctx(role), { ...notif, userId: OTHER_USER });
    expect((calls[0]!.values as { userId: string }).userId).toBe(OTHER_USER);
  });

  it.each(['intern', 'client'] as const)(
    '%s targeting another user is forced back to self',
    async (role) => {
      results = [[row(`user-${role}`)]];
      await repo.createNotification(ctx(role), { ...notif, userId: OTHER_USER });
      expect((calls[0]!.values as { userId: string }).userId).toBe(`user-${role}`);
    },
  );

  it('bulk create always writes to the caller, even for admin', async () => {
    results = [[row('user-admin')]];
    await repo.createNotifications(ctx('admin'), [notif, notif]);
    const values = calls[0]!.values as Array<{ userId: string }>;
    expect(values.map((v) => v.userId)).toEqual(['user-admin', 'user-admin']);
  });
});

describe('mutations never touch another user’s rows', () => {
  it.each(ROLES)('%s mark-read is keyed on id AND own user_id', async (role) => {
    results = [[]]; // the id belongs to someone else: no row matched
    const out = await repo.markNotificationRead(ctx(role), 'n-of-other');
    expect(out).toBeNull();
    const q = rendered(calls[0]);
    expect(q.sql).toContain('"notifications"."user_id" = $');
    expect(q.params).toEqual(expect.arrayContaining(['n-of-other', `user-${role}`]));
  });

  it.each(ROLES)('%s mark-all-read is self-scoped', async (role) => {
    results = [[{ id: 'a' }, { id: 'b' }]];
    expect(await repo.markAllNotificationsRead(ctx(role))).toBe(2);
    expect(rendered(calls[0]).params).toContain(`user-${role}`);
  });

  it.each(ROLES)('%s dismiss ignores ids outside own user_id', async (role) => {
    results = [[]];
    await repo.dismissNotifications(ctx(role), ['n-own', 'n-of-other']);
    const q = rendered(calls[0]);
    expect(q.sql).toContain('"notifications"."user_id" = $');
    expect(q.params).toEqual(expect.arrayContaining([`user-${role}`, 'n-own', 'n-of-other']));
    expect(calls.some((c) => c.op === 'delete')).toBe(false);
  });

  it.each(ROLES)('%s restore is self-scoped', async (role) => {
    results = [[]];
    await repo.restoreNotifications(ctx(role), ['n-of-other']);
    const q = rendered(calls[0]);
    expect(q.sql).toContain('"notifications"."user_id" = $');
    expect(q.params).toContain(`user-${role}`);
  });

  it('empty dismiss / restore batches issue no query', async () => {
    expect(await repo.dismissNotifications(ctx('client'), [])).toEqual([]);
    expect(await repo.restoreNotifications(ctx('client'), [])).toEqual([]);
    expect(calls).toHaveLength(0);
  });
});

describe('sender (C-759)', () => {
  const notif = { kind: 'checklist.deliver' as const, title: 'Hi', body: 'b', engagementId: 'e', companyName: 'Co', href: '#' };

  it('createNotification stamps the caller as the sender', async () => {
    results = [[row('user-manager')]];
    await repo.createNotification(ctx('manager'), notif);
    const stored = JSON.parse((calls[0]!.values as { description: string }).description);
    expect(stored.actorId).toBe('user-manager');
    expect(stored.actorName).toBe('manager');
  });

  it('reads the stored sender back', async () => {
    results = [[{ ...row('user-client'), description: JSON.stringify({ body: 'b', kind: 'checklist.deliver', actorId: 'p-1', actorName: 'Bharath K' }) }]];
    const [n] = await repo.listNotifications(ctx('client'));
    expect(n!.actorName).toBe('Bharath K');
    expect(n!.actorId).toBe('p-1');
  });

  it('an old row without a sender has none', async () => {
    results = [[row('user-client')]];
    const [n] = await repo.listNotifications(ctx('client'));
    expect(n!.actorName).toBeUndefined();
  });
});

describe('stored detail (notification detail pop-up)', () => {
  it('keeps the known detail keys as strings and drops the rest', async () => {
    results = [[row('user-intern')]];
    await repo.createNotificationsForUsers([
      {
        userId: 'user-intern',
        kind: 'checklist.review',
        title: 'Sent back to you',
        body: 'ESI Registration for Kaveri: add the challan',
        engagementId: 'e',
        companyName: 'Kaveri',
        href: '#',
        detail: { phase: 'Registrations', step: 'ESI Registration', to: 'Sent back', reason: 'add the challan', other: 'x', from: '' },
      } as Parameters<typeof repo.createNotificationsForUsers>[0][number],
    ]);
    const values = calls[0]!.values as Array<{ description: string }>;
    const stored = JSON.parse(values[0]!.description);
    expect(stored.detail).toEqual({ phase: 'Registrations', step: 'ESI Registration', to: 'Sent back', reason: 'add the challan' });
  });

  it('stores no detail when none is given', async () => {
    results = [[row('user-intern')]];
    await repo.createNotificationsForUsers([
      { userId: 'user-intern', kind: 'checklist.review', title: 'T', body: 'b', engagementId: 'e', companyName: 'C', href: '#' },
    ]);
    const values = calls[0]!.values as Array<{ description: string }>;
    expect(JSON.parse(values[0]!.description).detail).toBeUndefined();
  });
});

describe('body and detail (BUG-06, notification pop-up)', () => {
  const base = { id: 'n-1', title: 'Ready for review: GST', status: 'unread' as const, createdAt: new Date('2026-09-01T00:00:00Z'), dismissedAt: null };

  it('never shows the stored JSON when the body is empty; the title stands in', () => {
    const n = repo.toAppNotification({ ...base, description: JSON.stringify({ body: '', kind: 'compliance.task', href: '/app/lead/compliances' }) });
    expect(n.body).toBe('Ready for review: GST');
    expect(n.kind).toBe('compliance.task');
    const noBody = repo.toAppNotification({ ...base, description: JSON.stringify({ kind: 'compliance.task' }) });
    expect(noBody.body).toBe('Ready for review: GST');
    expect(noBody.body).not.toContain('{');
  });

  it('keeps a plain-text description as the body', () => {
    expect(repo.toAppNotification({ ...base, description: 'Hello there' }).body).toBe('Hello there');
    expect(repo.toAppNotification({ ...base, description: null }).body).toBe('Ready for review: GST');
  });

  it('reads the stored detail and recipients back, and writes them on create', async () => {
    const description = JSON.stringify({
      body: 'b',
      kind: 'email.sent',
      detail: { phase: 'Compliances', step: 'GST', from: 'In progress', to: 'Submitted for review', bogus: 1 },
      recipients: ['a@x.in'],
    });
    const n = repo.toAppNotification({ ...base, description });
    expect(n.detail).toEqual({ phase: 'Compliances', step: 'GST', from: 'In progress', to: 'Submitted for review' });
    expect(n.recipients).toEqual(['a@x.in']);
    expect(repo.toAppNotification({ ...base, description: JSON.stringify({ body: 'b', detail: 'x' }) }).detail).toBeUndefined();

    results = [[row('user-manager')]];
    await repo.createNotification(ctx('manager'), { ...notif, detail: { reason: 'Fix it', dueDate: '2026-10-14' }, recipients: ['b@x.in'] });
    const stored = JSON.parse((calls[0]!.values as { description: string }).description);
    expect(stored.detail).toEqual({ reason: 'Fix it', dueDate: '2026-10-14' });
    expect(stored.recipients).toEqual(['b@x.in']);
  });
});
