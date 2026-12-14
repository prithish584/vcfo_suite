import { describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';

vi.mock('@/db/client', () => ({ db: {} }));

const { serviceNotOff } = await import('@/db/repositories/scope-services');
const { budgets } = await import('@/db/schema');

describe('serviceNotOff', () => {
  it('checks for an exclude row of kind service for that service', () => {
    const q = new PgDialect().sqlToQuery(serviceNotOff(budgets.engagementId, 'svc-budget'));
    expect(q.sql).toMatch(/^not exists \(select 1 from "engagement_obligations"/);
    expect(q.sql).toContain('"budgets"."engagement_id"');
    expect(q.sql).toContain("= 'service'");
    expect(q.sql).toContain("= 'exclude'");
    expect(q.params).toEqual(['svc-budget']);
  });
});
