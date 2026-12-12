import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

/**
 * Staff mark a filing filed or reopen it. A client or developer is refused, an
 * instance outside the caller's scope reads as not found, a future date is refused,
 * and only a manager or admin may reopen.
 */

const assertEngagementAccess = vi.fn();
const recordAuditEvent = vi.fn();
let selected: unknown[] = [];
let updatedSet: Record<string, unknown> | null = null;
let insertedDetails: Record<string, unknown> | null = null;
const createNotificationsForUsers = vi.fn(async (_rows: Array<{ userId: string; href: string }>) => undefined);
vi.mock('@/db/repositories/notifications', () => ({
  createNotificationsForUsers: (rows: Array<{ userId: string; href: string }>) => createNotificationsForUsers(rows),
}));
vi.mock('@/db/repositories/engagement-recipients', () => ({
  resolveEngagementRecipients: vi.fn(async () => ({
    companyName: 'Acme Pvt Ltd',
    managers: [{ userId: 'u-manager' }],
    clients: [{ userId: 'u-client' }],
  })),
}));
vi.mock('@/db/repositories/compliance-tasks/shared', () => ({
  statutoryHref: (role: string, obligationId: string, id: string) => `/app/${role}/compliances/obligations/${obligationId}/${id}`,
}));

// Filing events are written fire-and-forget after the action; they are tested in filing-events.test.ts.
vi.mock('@/db/repositories/filing-events', () => ({ recordFilingEvent: async () => undefined, windowEventLabel: () => '' }));
vi.mock('@/db/client', () => ({
  db: {
    select: () => {
      const chain: Record<string, unknown> = {};
      for (const k of ['from', 'where', 'leftJoin']) chain[k] = () => chain;
      chain.limit = async () => selected;
      return chain;
    },
    insert: () => ({
      values: (v: Record<string, unknown>) => {
        insertedDetails = v;
        return { onConflictDoUpdate: async () => undefined };
      },
    }),
    update: () => ({
      set: (v: Record<string, unknown>) => {
        updatedSet = v;
        return { where: () => ({ returning: async () => [{ id: 'f1', status: v.status, filedOn: v.filedOn }] }) };
      },
    }),
  },
}));
vi.mock('@/db/repositories/engagements', () => ({
  assertEngagementAccess: (...a: unknown[]) => assertEngagementAccess(...a),
}));
vi.mock('@/db/repositories/audit-events', () => ({
  recordAuditEvent: (...a: unknown[]) => recordAuditEvent(...a),
}));

const { markFilingFiled, reopenFiling } = await import('@/db/repositories/filing-status');

const ctx = (role: AuthContext['role']): AuthContext => ({ userId: `u-${role}`, email: `${role}@x`, name: role, role });
const OPEN = {
  id: 'f1',
  engagementId: 'e1',
  obligationId: 'gst-3b',
  periodLabel: 'Oct 2026',
  particular: 'GSTR-3B',
  status: 'in-progress',
  filedOn: null,
  filedNote: null,
  dueDate: '2026-10-20',
  stage: null,
  reviewerId: null,
  approvedOn: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  selected = [OPEN];
  updatedSet = null;
  insertedDetails = null;
  assertEngagementAccess.mockResolvedValue({ ok: true, dbId: 'e1' });
});

describe('markFilingFiled', () => {
  it('lets a lead in scope mark a filing filed and audits it', async () => {
    const row = await markFilingFiled(ctx('intern'), 'f1', { filedOn: '2026-10-18' });
    expect(row.status).toBe('filed');
    expect(updatedSet).toMatchObject({ status: 'filed', filedOn: '2026-10-18' });
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'compliance.filed', metadata: expect.objectContaining({ onTime: true }) }),
    );
  });

  it('records who filed it and tells the manager and the client (BUG-08)', async () => {
    await markFilingFiled(ctx('intern'), 'f1', { filedOn: '2026-10-18' });
    expect(insertedDetails).toMatchObject({ instanceId: 'f1', filedBy: 'u-intern' });
    expect(insertedDetails?.updatedAt).toBeInstanceOf(Date);
    const rows = createNotificationsForUsers.mock.calls[0]?.[0] ?? [];
    expect(rows.map((r) => r.userId).sort()).toEqual(['u-client', 'u-manager']);
    expect(rows.find((r) => r.userId === 'u-client')?.href).toContain('/app/client/');
  });

  it('refuses a lead on a filing that waits for review; the reviewer or a manager may file it (BUG-08)', async () => {
    for (const waiting of [{ stage: 'review' }, { stage: 'rework' }, { reviewerId: 'u-rev' }]) {
      selected = [{ ...OPEN, ...waiting }];
      await expect(markFilingFiled(ctx('intern'), 'f1', { filedOn: '2026-10-18' })).rejects.toMatchObject({ status: 409 });
    }
    expect(updatedSet).toBeNull();
    selected = [{ ...OPEN, reviewerId: 'u-intern' }];
    await expect(markFilingFiled(ctx('intern'), 'f1', { filedOn: '2026-10-18' })).resolves.toMatchObject({ status: 'filed' });
    selected = [{ ...OPEN, stage: 'review' }];
    await expect(markFilingFiled(ctx('manager'), 'f1', { filedOn: '2026-10-18' })).resolves.toMatchObject({ status: 'filed' });
    selected = [{ ...OPEN, reviewerId: 'u-rev', approvedOn: '2026-10-17' }];
    await expect(markFilingFiled(ctx('intern'), 'f1', { filedOn: '2026-10-18' })).resolves.toMatchObject({ status: 'filed' });
  });

  it('records an imported filing without a review check, a filer or a bell row', async () => {
    selected = [{ ...OPEN, stage: 'review' }];
    await expect(
      markFilingFiled(ctx('intern'), 'f1', { filedOn: '2026-10-18', source: 'import' }),
    ).resolves.toMatchObject({ status: 'filed' });
    expect(insertedDetails).toBeNull();
    expect(createNotificationsForUsers).not.toHaveBeenCalled();
  });

  it('refuses a client and a developer before any read', async () => {
    await expect(markFilingFiled(ctx('client'), 'f1')).rejects.toMatchObject({ status: 403 });
    await expect(markFilingFiled(ctx('developer'), 'f1')).rejects.toMatchObject({ status: 403 });
    expect(assertEngagementAccess).not.toHaveBeenCalled();
  });

  it('reads another firm’s filing as not found', async () => {
    assertEngagementAccess.mockResolvedValue({ ok: false, dbId: 'e1', forbidden: true });
    await expect(markFilingFiled(ctx('manager'), 'f1')).rejects.toMatchObject({ status: 404 });
    expect(updatedSet).toBeNull();
  });

  it('refuses a future date and a filing already filed', async () => {
    await expect(markFilingFiled(ctx('admin'), 'f1', { filedOn: '2999-01-01' })).rejects.toMatchObject({ status: 400 });
    selected = [{ ...OPEN, status: 'filed', filedOn: '2026-10-01' }];
    await expect(markFilingFiled(ctx('admin'), 'f1')).rejects.toMatchObject({ status: 409 });
  });
});

describe('reopenFiling', () => {
  it('lets a manager reopen a filed filing', async () => {
    selected = [{ ...OPEN, status: 'filed', filedOn: '2026-10-01' }];
    const row = await reopenFiling(ctx('manager'), 'f1');
    expect(row.filedOn).toBeNull();
    expect(recordAuditEvent).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'compliance.reopened' }));
  });

  it('refuses a lead', async () => {
    selected = [{ ...OPEN, status: 'filed', filedOn: '2026-10-01' }];
    await expect(reopenFiling(ctx('intern'), 'f1')).rejects.toMatchObject({ status: 403 });
  });
});
