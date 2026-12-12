import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';

/**
 * Q13: keep one year of notification history. The job deletes bell rows older than 365 days,
 * in batches, from the notifications table only.
 */

type Call = { op: string; table?: unknown; where?: SQL; limit?: number };
const calls: Call[] = [];
let results: unknown[][] = [];
function chain(call: Call): unknown {
  const c: Record<string, unknown> = {
    from: (t: unknown) => {
      call.table = t;
      return c;
    },
    limit: (n: number) => {
      call.limit = n;
      return c;
    },
    returning: () => c,
    where: (w: SQL) => {
      call.where = w;
      return c;
    },
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(results.shift() ?? []).then(res, rej),
  };
  return c;
}
vi.mock('server-only', () => ({}));
vi.mock('@/db/client', () => ({
  db: {
    select: () => {
      const call: Call = { op: 'select' };
      calls.push(call);
      return chain(call);
    },
    delete: (t: unknown) => {
      const call: Call = { op: 'delete', table: t };
      calls.push(call);
      return chain(call);
    },
  },
}));
vi.mock('./client', () => ({ inngest: { createFunction: () => ({}) } }));
vi.mock('@/jobs/dev-controls', () => ({ PAUSED: {}, skipWhenPaused: vi.fn(), withRunNow: () => ({}) }));

const repo = await import('@/db/repositories/notifications');
const { runNotificationRetention, NOTIFICATION_RETENTION_CRON } = await import('./notification-retention');
const { notifications } = await import('@/db/schema');
const dialect = new PgDialect();
const ids = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ id: `n${from + i}` }));

beforeEach(() => {
  calls.length = 0;
  results = [];
});

describe('notification retention', () => {
  it('keeps 365 days', () => {
    expect(repo.NOTIFICATION_RETENTION_DAYS).toBe(365);
    const now = new Date('2026-12-12T00:00:00Z');
    expect(repo.notificationRetentionCutoff(now).toISOString()).toBe('2025-12-12T00:00:00.000Z');
  });

  it('runs daily in the night, India time', () => {
    expect(NOTIFICATION_RETENTION_CRON).toBe('TZ=Asia/Kolkata 30 3 * * *');
  });

  it('deletes in batches until none is left, and touches only the notifications table', async () => {
    const cutoff = new Date('2025-12-12T00:00:00Z');
    results = [ids(2), ids(2), ids(2, 2), ids(2, 2), ids(1, 4), ids(1, 4)];
    const out = await repo.systemDeleteNotificationsOlderThan(cutoff, { batchSize: 2 });
    expect(out).toEqual({ deleted: 5, batches: 3, more: false });
    expect(calls.map((c) => c.op)).toEqual(['select', 'delete', 'select', 'delete', 'select', 'delete']);
    for (const c of calls) expect(c.table).toBe(notifications);
    expect(calls.filter((c) => c.op === 'select').every((c) => c.limit === 2)).toBe(true);
    // Every statement is bounded by the cut-off.
    for (const c of calls) {
      const q = dialect.sqlToQuery(c.where!);
      expect(q.sql).toContain('"created_at" <');
      expect(q.params).toContain(cutoff.toISOString());
    }
  });

  it('stops at the batch cap and says more is left', async () => {
    results = [ids(2), ids(2), ids(2, 2), ids(2, 2)];
    const out = await repo.systemDeleteNotificationsOlderThan(new Date('2025-12-12T00:00:00Z'), { batchSize: 2, maxBatches: 2 });
    expect(out).toEqual({ deleted: 4, batches: 2, more: true });
  });

  it('a second run with nothing old deletes nothing', async () => {
    results = [[]];
    expect(await repo.systemDeleteNotificationsOlderThan(new Date())).toEqual({ deleted: 0, batches: 0, more: false });
    expect(calls.map((c) => c.op)).toEqual(['select']);
  });

  it('the job deletes what is older than one year from now', async () => {
    results = [[]];
    const out = await runNotificationRetention(new Date('2026-12-12T00:00:00Z'));
    expect(out).toEqual({ cutoff: '2025-12-12T00:00:00.000Z', deleted: 0, batches: 0, more: false });
  });
});
