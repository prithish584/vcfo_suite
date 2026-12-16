import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

/**
 * Staff mark a filing filed or reopen it. A client or developer is refused, an
 * instance outside the caller's scope reads as not found, a future date is refused,
 * and only a manager or admin may reopen.
 *
 * Approval chain (16 Dec 2026): a lead or manager marks an approved filing "filed", and that
 * sends the filing details for the check. The checker files it; the sender is the filer.
 * An admin may still mark a filing filed at any step, and the audit row says so.
 */

const assertEngagementAccess = vi.fn();
const recordAuditEvent = vi.fn();
let selected: unknown[] = [];
let updatedSet: Record<string, unknown> | null = null;
let workflowSet: Record<string, unknown> | null = null;
let proofs: Array<Record<string, unknown>> = [];
const createDocument = vi.fn(async () => undefined);
vi.mock('@/db/repositories/documents', () => ({ createDocument: (...a: unknown[]) => createDocument(...(a as [])) }));
let insertedDetails: Record<string, unknown> | null = null;
const createNotificationsForUsers = vi.fn(async (_rows: Array<{ userId: string; href: string }>) => undefined);
vi.mock('@/db/repositories/notifications', () => ({
  createNotificationsForUsers: (rows: Array<{ userId: string; href: string }>) => createNotificationsForUsers(rows),
}));
vi.mock('@/db/repositories/engagement-recipients', () => ({
  resolveEngagementRecipients: vi.fn(async () => ({
    companyName: 'Acme Pvt Ltd',
    managers: [{ userId: 'u-manager' }],
    admins: [{ userId: 'u-admin' }],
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
      // A read with no limit is the proof list.
      chain.then = (res: (v: unknown) => unknown) => Promise.resolve(proofs).then(res);
      return chain;
    },
    insert: () => ({
      values: (v: Record<string, unknown>) => {
        if ('stage' in v || 'reviewStep' in v) workflowSet = v;
        else insertedDetails = v;
        return { onConflictDoUpdate: async () => undefined };
      },
    }),
    update: () => ({
      set: (v: Record<string, unknown>) => {
        if ('status' in v) updatedSet = v;
        else workflowSet = v;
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
  workflowSet = null;
  insertedDetails = null;
  proofs = [{ kind: 'acknowledgement', storagePath: 'e1/f1/ack.pdf', fileName: 'ack.pdf', mime: 'application/pdf', sizeBytes: 10 }];
  assertEngagementAccess.mockResolvedValue({ ok: true, dbId: 'e1' });
});

describe('markFilingFiled', () => {
  const APPROVED = { ...OPEN, approvedOn: '2026-10-17' };
  const AT_CHECK = { ...APPROVED, stage: 'review', reviewStep: 'filing', filingSentBy: 'u-intern', filingOn: '2026-10-18' };

  it('a lead marks an approved filing filed: the details go to the manager for the check', async () => {
    selected = [APPROVED];
    const row = await markFilingFiled(ctx('intern'), 'f1', { filedOn: '2026-10-18' });
    expect(row.status).toBe('filing-check');
    expect(updatedSet).toBeNull();
    expect(workflowSet).toMatchObject({ stage: 'review', reviewStep: 'filing', filingOn: '2026-10-18', filingSentBy: 'u-intern' });
    expect(recordAuditEvent).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'compliance.filing_sent' }));
    const rows = createNotificationsForUsers.mock.calls[0]?.[0] ?? [];
    expect(rows.map((r) => r.userId)).toEqual(['u-manager']);
  });

  it('a manager\'s own filing details go to an admin for the check (Q4)', async () => {
    selected = [APPROVED];
    await markFilingFiled(ctx('manager'), 'f1', { filedOn: '2026-10-18' });
    const rows = createNotificationsForUsers.mock.calls[0]?.[0] ?? [];
    expect(rows.map((r) => r.userId)).toEqual(['u-admin']);
  });

  it('needs an acknowledgement or a challan before the details go for the check (Q5)', async () => {
    selected = [APPROVED];
    proofs = [{ kind: 'working', storagePath: 'x', fileName: 'w.xlsx', mime: 'x', sizeBytes: 1 }];
    await expect(markFilingFiled(ctx('intern'), 'f1', { filedOn: '2026-10-18' })).rejects.toMatchObject({ status: 409 });
    expect(workflowSet).toBeNull();
  });

  it('the manager\'s check files it, records the lead as the filer and copies the proofs to the vault', async () => {
    selected = [AT_CHECK];
    const row = await markFilingFiled(ctx('manager'), 'f1', {});
    expect(row.status).toBe('filed');
    expect(updatedSet).toMatchObject({ status: 'filed', filedOn: '2026-10-18' });
    expect(insertedDetails).toMatchObject({ instanceId: 'f1', filedBy: 'u-intern' });
    expect(workflowSet).toMatchObject({ reviewStep: null });
    expect(createDocument).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ fileName: 'ack.pdf', sharedWithClient: true }));
    const rows = createNotificationsForUsers.mock.calls[0]?.[0] ?? [];
    expect(rows.map((r) => r.userId)).toEqual(['u-client']);
    expect(rows.find((r) => r.userId === 'u-client')?.href).toContain('/app/client/');
  });

  it('refuses the sender as their own checker, and a lead before approval', async () => {
    selected = [AT_CHECK];
    await expect(markFilingFiled(ctx('intern'), 'f1', {})).rejects.toMatchObject({ status: 403 });
    for (const waiting of [{ stage: 'review' }, { stage: 'rework' }, { reviewerId: 'u-rev' }, {}]) {
      selected = [{ ...OPEN, ...waiting }];
      await expect(markFilingFiled(ctx('intern'), 'f1', { filedOn: '2026-10-18' })).rejects.toMatchObject({ status: 409 });
      await expect(markFilingFiled(ctx('manager'), 'f1', { filedOn: '2026-10-18' })).rejects.toMatchObject({ status: 409 });
    }
    expect(updatedSet).toBeNull();
  });

  it('lets an admin mark it filed at any step, and audits the override', async () => {
    selected = [{ ...OPEN, stage: 'review' }];
    await expect(markFilingFiled(ctx('admin'), 'f1', { filedOn: '2026-10-18' })).resolves.toMatchObject({ status: 'filed' });
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'compliance.filed', metadata: expect.objectContaining({ adminOverride: true, onTime: true }) }),
    );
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
