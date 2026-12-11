import { describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';

vi.mock('server-only', () => ({}));
vi.mock('@/db/client', () => ({ db: {} }));
vi.mock('@/db/repositories/engagement-clients', () => ({ listClientMemberEngagementIds: vi.fn() }));
vi.mock('@/db/repositories/engagement-leads-membership', () => ({ listLeadMemberEngagementIds: vi.fn() }));
vi.mock('@/db/repositories/engagement-managers-membership', () => ({ listManagerMemberEngagementIds: vi.fn() }));

const { liveOnly } = await import('./scope');
const dialect = new PgDialect();

describe('liveOnly (leftover demo and test engagements)', () => {
  it('excludes engagements flagged is_demo for ordinary staff', () => {
    const cond = liveOnly({});
    expect(cond).toBeDefined();
    expect(dialect.sqlToQuery(cond!).sql).toContain('"is_demo" = $');
  });

  it('applies no filter when an admin switched demo records on', () => {
    expect(liveOnly({ showDemo: true })).toBeUndefined();
  });

  it('applies no filter inside the demo database', () => {
    expect(liveOnly({ demo: true })).toBeUndefined();
  });
});
