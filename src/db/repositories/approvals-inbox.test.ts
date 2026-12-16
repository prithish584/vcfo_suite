import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';

import type { AuthContext } from '@/auth/guards';

/**
 * Scope of the approval inbox (Phase 4 item 4):
 *   owner  — a card prepared for this person is theirs to act on; a lead gets no step approvals;
 *   admin  — every engagement, no scope lookup, plus other people's cards that need a manager;
 *   other firm denied — an engagement outside the scope never reaches a query, and an empty scope
 *            runs no engagement query at all (only the person's own cards with no engagement);
 *   client — their own cards and their own OTP requests only; no staff source runs;
 *   developer and partner — refused before any query.
 */

type Call = { op: string; where?: SQL };
const calls: Call[] = [];
let results: unknown[][] = [];

function chain(call: Call): unknown {
  const c: Record<string, unknown> = {
    from: () => c,
    innerJoin: () => c,
    leftJoin: () => c,
    orderBy: () => c,
    limit: () => c,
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
    selectDistinct: () => {
      const call: Call = { op: 'selectDistinct' };
      calls.push(call);
      return chain(call);
    },
  },
}));

const listScopedEngagementIds = vi.fn();
vi.mock('@/db/repositories/engagements', () => ({ listScopedEngagementIds: (...a: unknown[]) => listScopedEngagementIds(...a) }));
const listMyPendingOtpRequests = vi.fn();
vi.mock('@/db/repositories/agent-otp', () => ({ listMyPendingOtpRequests: (...a: unknown[]) => listMyPendingOtpRequests(...a) }));
const mustDiffer = vi.fn();
vi.mock('@/db/repositories/firm-settings', () => ({ systemGetAssistCertifierMustDiffer: () => mustDiffer() }));
const loadStaffEngagements = vi.fn();
vi.mock('@/lib/ask/tools/staff-data', () => ({ loadStaffEngagements: (...a: unknown[]) => loadStaffEngagements(...a) }));

const repo = await import('@/db/repositories/approvals-inbox');
const dialect = new PgDialect();
const OWN = '11111111-1111-1111-1111-111111111101';
const OTHER_FIRM = '22222222-2222-2222-2222-222222222202';
const NOW = new Date('2026-11-29T10:00:00.000Z');

function ctx(role: AuthContext['role'], userId = `user-${role}`): AuthContext {
  return { userId, email: `${role}@vcfo.local`, name: role, role, ...(role === 'intern' ? { internId: 'lead-1' } : {}) };
}

const params = (call: Call | undefined) => (call?.where ? dialect.sqlToQuery(call.where).params : []);
const sqlOf = (call: Call | undefined) => (call?.where ? dialect.sqlToQuery(call.where).sql : '');

const card = (over: Record<string, unknown> = {}) => ({
  id: 'cs-1',
  title: 'Fill 4 answers from the PAN',
  createdAt: new Date('2026-11-28T09:00:00.000Z'),
  expiresAt: new Date('2026-12-05T09:00:00.000Z'),
  profileId: 'user-intern',
  companyName: 'Acme Pvt Ltd',
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
  results = [];
  listScopedEngagementIds.mockResolvedValue([OWN]);
  listMyPendingOtpRequests.mockResolvedValue([]);
  loadStaffEngagements.mockResolvedValue([]);
  mustDiffer.mockResolvedValue(false);
});

describe('refused roles', () => {
  it.each(['developer', 'partner'] as const)('%s is refused before any query', async (role) => {
    await expect(repo.listApprovalsInbox(ctx(role), NOW)).rejects.toBeInstanceOf(repo.ApprovalsInboxForbiddenError);
    expect(calls).toHaveLength(0);
    expect(listScopedEngagementIds).not.toHaveBeenCalled();
  });
});

describe('owner (project lead)', () => {
  it('lists their own card as theirs, scoped to the engagements they lead, with no step approvals', async () => {
    results = [[card()], [], []];
    const items = await repo.listApprovalsInbox(ctx('intern'), NOW);
    expect(listScopedEngagementIds).toHaveBeenCalledOnce();
    expect(loadStaffEngagements).not.toHaveBeenCalled();
    // own cards, then OTP, attestations and filings; no manager-card query for a lead
    expect(calls.map((c) => c.op)).toEqual(['select', 'select', 'select', 'select']);
    expect(params(calls[0])).toContain('user-intern');
    expect(params(calls[0])).toContain(OWN);
    for (const call of calls.slice(1)) expect(params(call)).toContain(OWN);
    expect(items).toEqual([
      expect.objectContaining({ id: 'changeset:cs-1', kind: 'changeset', client: 'Acme Pvt Ltd', href: '/app/lead/ask?changeset=cs-1', actor: { label: 'You', you: true }, due: '2026-12-05T09:00:00.000Z' }),
    ]);
  });
});

describe('firm admin', () => {
  it('reads every engagement, other people\'s cards that need a manager, steps, OTPs and certifier checks', async () => {
    results = [
      [],
      [card({ id: 'cs-2', profileId: 'user-intern' })],
      [{ r: { id: 'otp-1', purpose: 'evc', sentTo: 'mobile ending 4821', requestedAt: new Date('2026-11-29T09:58:00.000Z'), expiresAt: new Date('2026-11-29T10:08:00.000Z') }, companyName: 'Beta LLP' }],
      [{ id: 'run-1', subAgent: 'spice-a', userId: 'user-admin', userName: 'Asha', startedAt: new Date('2026-11-27T08:00:00.000Z'), companyName: 'Acme Pvt Ltd' }],
    ];
    mustDiffer.mockResolvedValue(true);
    const items = await repo.listApprovalsInbox(ctx('admin'), NOW);
    expect(listScopedEngagementIds).not.toHaveBeenCalled();
    expect(loadStaffEngagements).toHaveBeenCalledOnce();
    expect(calls.map((c) => c.op)).toEqual(['select', 'selectDistinct', 'select', 'select', 'select']);
    expect(sqlOf(calls[1])).toContain("->> 'needsManager' = 'true'");
    expect(params(calls[1])).not.toContain(OWN);
    const byId = new Map(items.map((i) => [i.id, i]));
    expect(byId.get('changeset:cs-2')).toMatchObject({ actor: { label: 'Manager or admin', you: true }, href: '/app/admin/ask?changeset=cs-2' });
    expect(byId.get('otp:otp-1')).toMatchObject({ title: 'Type the EVC OTP sent to mobile ending 4821', client: 'Beta LLP', href: '/app/admin/assist-runs?state=your_turn' });
    // The admin ran this form and the firm wants a different certifier: listed, not theirs to act on.
    expect(byId.get('attestation:run-1')).toMatchObject({ actor: { label: 'A certifier other than Asha', you: false }, href: '/app/admin/assist-runs?run=run-1' });
    expect(items.at(-1)!.id).toBe('attestation:run-1');
    // The OTP lapses first, so it leads.
    expect(items[0]!.id).toBe('otp:otp-1');
  });
});

describe('other firm denied', () => {
  it('a manager never queries an engagement outside their scope', async () => {
    listScopedEngagementIds.mockResolvedValue([OWN]);
    results = [[], [], [], [], []];
    await repo.listApprovalsInbox(ctx('manager'), NOW);
    expect(calls).toHaveLength(5);
    for (const call of calls) {
      expect(params(call)).not.toContain(OTHER_FIRM);
      expect(params(call)).toContain(OWN);
    }
  });

  it('with no engagement in scope, only the person\'s own cards with no engagement are read', async () => {
    listScopedEngagementIds.mockResolvedValue([]);
    results = [[card({ id: 'cs-3', profileId: 'user-manager', companyName: null })]];
    const items = await repo.listApprovalsInbox(ctx('manager'), NOW);
    expect(calls).toHaveLength(1);
    expect(sqlOf(calls[0])).toContain('"ask_changesets"."engagement_id" is null');
    expect(items.map((i) => i.id)).toEqual(['changeset:cs-3']);
  });
});

describe('client', () => {
  it('sees only their own cards and their own OTP requests', async () => {
    listMyPendingOtpRequests.mockResolvedValue([
      { id: 'otp-9', engagementId: 'eng-own', title: 'SBC is filing your GSTR-3B (Oct 2026). The GST portal sent an EVC OTP to the authorised signatory.', requestedAt: '2026-11-29T09:59:00.000Z', expiresAt: '2026-11-29T10:09:00.000Z' },
    ]);
    results = [[card({ id: 'cs-4', profileId: 'user-client' })], [{ id: 'eng-own', companyName: 'Own Co' }]];
    const items = await repo.listApprovalsInbox(ctx('client'), NOW);
    expect(listMyPendingOtpRequests).toHaveBeenCalledOnce();
    expect(loadStaffEngagements).not.toHaveBeenCalled();
    expect(mustDiffer).not.toHaveBeenCalled();
    expect(calls.map((c) => c.op)).toEqual(['select', 'select', 'select']);
    expect(params(calls[0])).toContain('user-client');
    expect(items.map((i) => [i.id, i.href, i.client])).toEqual([
      ['otp:otp-9', '/app/client/overview', 'Own Co'],
      ['changeset:cs-4', '/app/client/ask?changeset=cs-4', 'Acme Pvt Ltd'],
    ]);
  });
});

describe('filing approvals (approval chain)', () => {
  const filing = (over: Record<string, unknown> = {}) => ({
    id: 'inst-1',
    obligationId: 'gstr-3b',
    periodLabel: 'Nov 2026',
    status: 'pending',
    filedOn: null,
    particular: 'GSTR-3B',
    companyName: 'Acme Pvt Ltd',
    managerId: 'user-manager',
    adminId: null,
    stage: 'review',
    reviewStep: 'manager',
    reviewerId: 'user-manager',
    submittedBy: 'user-intern',
    submittedAt: new Date('2026-11-29T08:00:00.000Z'),
    managerApprovedBy: null,
    adminApprovedBy: null,
    filingSentBy: null,
    updatedAt: new Date('2026-11-29T08:00:00.000Z'),
    approvedOn: null,
    filingSentByRole: null,
    ...over,
  });

  it('lists a lead\'s submitted filing for the manager, and not for the lead who sent it', async () => {
    results = [[], [], [], [], [filing()]];
    const forManager = await repo.listApprovalsInbox(ctx('manager'), NOW);
    expect(forManager.map((i) => i.id)).toContain('filing:inst-1');
    calls.length = 0;
    results = [[], [], [], [filing()]];
    const forLead = await repo.listApprovalsInbox(ctx('intern'), NOW);
    expect(forLead.map((i) => i.id)).not.toContain('filing:inst-1');
  });

  it('lists a manager-approved filing for an admin, not for the manager who approved it', async () => {
    const row = filing({ reviewStep: 'admin', managerApprovedBy: 'user-manager' });
    results = [[], [], [], [], [row]];
    const forManager = await repo.listApprovalsInbox(ctx('manager'), NOW);
    expect(forManager.map((i) => i.id)).not.toContain('filing:inst-1');
    calls.length = 0;
    results = [[], [], [], [], [row]];
    const forAdmin = await repo.listApprovalsInbox(ctx('admin'), NOW);
    expect(forAdmin.map((i) => i.id)).toContain('filing:inst-1');
  });
});
