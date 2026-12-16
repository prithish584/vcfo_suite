import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';

/**
 * The compliance generation job as a repository (M1 onboarding):
 *  - reconcile looks only at periods due inside [lowerBound, horizon], so a period that merely aged
 *    out of the window is never deleted;
 *  - the one-engagement run filters in SQL;
 *  - a project with a track-from month is generated and reconciled from that month.
 * The database is a small fake that records each query, so no Postgres is needed.
 */

type Rec = { op: string; where?: unknown; values?: unknown };
const calls: Rec[] = [];
let selectQueue: unknown[][] = [];

function chain(result: unknown, rec: Rec) {
  const c: Record<string, unknown> = {};
  const self = () => c;
  Object.assign(c, {
    from: self,
    innerJoin: self,
    leftJoin: self,
    orderBy: self,
    limit: self,
    values: (v: unknown) => {
      rec.values = v;
      return c;
    },
    onConflictDoNothing: self,
    onConflictDoUpdate: self,
    where: (w: unknown) => {
      rec.where = w;
      return c;
    },
    then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => Promise.resolve(result).then(resolve, reject),
  });
  return c;
}

vi.mock('server-only', () => ({}));
// The compliance profile has its own tests; here no project has one.
vi.mock('./engagement-obligations', () => ({ systemObligationProfiles: async () => new Map() }));
// Branches have their own tests (src/lib/branches); here no project has one.
vi.mock('./branches', () => ({ systemBranchData: async () => new Map() }));
vi.mock('@/db/client', () => ({
  db: {
    select: () => {
      const rec: Rec = { op: 'select' };
      calls.push(rec);
      return chain(selectQueue.shift() ?? [], rec);
    },
    insert: () => {
      const rec: Rec = { op: 'insert' };
      calls.push(rec);
      return chain(undefined, rec);
    },
    delete: () => {
      const rec: Rec = { op: 'delete' };
      calls.push(rec);
      return chain(undefined, rec);
    },
  },
}));

const { planReconcile, systemGenerateComplianceInstances } = await import('@/db/repositories/compliance');
type EngagementRow = typeof import('@/db/schema').engagements.$inferSelect;

const dialect = new PgDialect();
const render = (where: unknown) => dialect.sqlToQuery(where as SQL);

const ENGAGEMENT = '0f5d7a3e-1b2c-4d5e-8f90-123456789abc';

function engagementRow(overrides: Partial<EngagementRow> = {}) {
  return {
    id: ENGAGEMENT,
    companyName: 'Nimbus Softworks India Private Limited',
    entityLegalForm: 'company',
    incorporationDate: '2021-08-17',
    expectedCoiOn: null,
    complianceStartOn: '2026-04-01',
    complianceQuestionnaire: null,
    checklistState: { 'reg-4': { status: 'completed', responses: { gstRegistrationDate: '2021-10-01' } } },
    internId: 'lead-1',
    adminId: null,
    ...overrides,
  } as EngagementRow;
}

const row = (id: string, dueDate: string, overrides: Record<string, unknown> = {}) => ({
  id,
  obligationId: 'gst-gstr-3b',
  periodLabel: `label-${id}`,
  dueDate,
  windowFrom: null,
  stage: null,
  stageBy: null,
  hasWorkflow: null,
  hasDetails: null,
  proofs: 0,
  events: 0,
  ...overrides,
});

beforeEach(() => {
  calls.length = 0;
  selectQueue = [];
});

describe('planReconcile with a lower bound', () => {
  const bounds = { lowerBound: '2025-12-01', horizonEnd: '2028-12-09' };

  it('never touches a period that merely aged out of the window', () => {
    const plan = planReconcile([row('aged', '2025-05-20'), row('aged-worked', '2025-06-20', { hasDetails: 'aged-worked' })], new Set(), bounds);
    expect(plan).toEqual({ remove: [], markNa: [], restore: [] });
  });

  it('removes or marks only the open periods inside the window that are no longer generated', () => {
    const plan = planReconcile(
      [
        row('gone', '2026-04-20'),
        row('worked', '2026-04-11', { obligationId: 'gst-gstr-1', proofs: 1 }),
        row('kept', '2026-05-20', { periodLabel: 'Apr 2026' }),
        row('back', '2026-06-20', { periodLabel: 'May 2026', stage: 'not-applicable', stageBy: null, hasWorkflow: 'back' }),
        row('person-na', '2026-03-20', { stage: 'not-applicable', stageBy: 'user-1', hasWorkflow: 'person-na' }),
        row('beyond', '2029-01-20'),
      ],
      new Set(['gst-gstr-3b|Apr 2026', 'gst-gstr-3b|May 2026']),
      bounds,
    );
    expect(plan).toEqual({ remove: ['gone'], markNa: ['worked'], restore: ['back'] });
  });

  it('treats the lower bound as inclusive', () => {
    expect(planReconcile([row('edge', '2025-12-01')], new Set(), bounds).remove).toEqual(['edge']);
    expect(planReconcile([row('edge', '2025-11-30')], new Set(), bounds).remove).toEqual([]);
  });
});

describe('systemGenerateComplianceInstances', () => {
  const asOf = new Date(2026, 11, 9);

  it('filters the one-engagement run in SQL and generates from the track-from month', async () => {
    selectQueue = [
      [], // engagements with a trigger row
      [engagementRow()], // engagements without one
      [], // approved calendar changes
      [{ id: 'owner-uuid' }], // the owner's profile
      [row('march', '2026-04-20', { periodLabel: 'Mar 2026' }), row('dec', '2025-12-20', { periodLabel: 'Nov 2025' })],
    ];

    const result = await systemGenerateComplianceInstances(asOf, { engagementDbId: ENGAGEMENT });

    const selects = calls.filter((c) => c.op === 'select');
    for (const read of selects.slice(0, 2)) {
      const q = render(read.where);
      expect(q.sql).toContain('"engagements"."id" = $1');
      expect(q.params).toEqual([ENGAGEMENT]);
    }

    // Reconcile reads only rows due inside the window: from the look-back floor (older than the
    // track-from month, so look-back rows leave the calendar) to the horizon.
    const reconcile = render(selects[4].where);
    expect(reconcile.sql).toContain('"compliance_instances"."due_date" >= ');
    expect(reconcile.sql).toContain('"compliance_instances"."due_date" <= ');
    expect(reconcile.params).toEqual(expect.arrayContaining([ENGAGEMENT, '2025-12-01', '2028-12-09']));

    // The March and November periods were generated by the old look-back; they are not any more.
    const deleted = calls.filter((c) => c.op === 'delete');
    expect(deleted).toHaveLength(1);
    expect(render(deleted[0].where).params).toEqual(['march', 'dec']);

    // The upsert writes in chunks of 100; the obligation seed is the other insert.
    const instances = calls
      .filter((c) => c.op === 'insert')
      .flatMap((c) => c.values as Array<Record<string, unknown>>)
      .filter((v) => v.engagementId === ENGAGEMENT && 'dueDate' in v);
    expect(instances.length).toBeGreaterThan(0);
    expect(instances.every((v) => String(v.dueDate) >= '2026-05-01')).toBe(true);
    expect(instances.some((v) => v.obligationId === 'gst-gstr-3b' && v.periodLabel === 'Apr 2026')).toBe(true);
    expect(instances.some((v) => v.periodLabel === 'Mar 2026')).toBe(false);
    expect(instances.every((v) => v.ownerId === 'owner-uuid')).toBe(true);
    expect(result.reconciled).toBe(2);
    expect(result.generated).toBe(instances.length);
  });

  it('keeps the look-back window for a project without a track-from month', async () => {
    selectQueue = [[], [engagementRow({ complianceStartOn: null })], [], [{ id: 'owner-uuid' }], [row('aged', '2025-05-20')]];

    await systemGenerateComplianceInstances(asOf, { engagementDbId: ENGAGEMENT });

    const reconcile = render(calls.filter((c) => c.op === 'select')[4].where);
    expect(reconcile.params).toEqual(expect.arrayContaining(['2025-12-01', '2028-12-09']));
    // The aged-out row came back from the fake database, but reconcile still leaves it alone.
    expect(calls.some((c) => c.op === 'delete')).toBe(false);
  });

  it('reads nothing for an id that is not a uuid', async () => {
    const result = await systemGenerateComplianceInstances(asOf, { engagementDbId: 'e1' });
    expect(result).toEqual({ engagements: 0, generated: 0, upserted: 0, reconciled: 0, digest: [] });
    expect(calls).toHaveLength(0);
  });
});
