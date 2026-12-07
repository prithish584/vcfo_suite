import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/db/client', async () => (await import('./test-db')).dbModule);
const notifications = { createNotificationsForUsers: vi.fn(async () => []) };
vi.mock('../notifications', () => notifications);
const email = { sendEmail: vi.fn(async () => ({ ok: true })) };
vi.mock('@/lib/email/send-email', () => email);
vi.mock('../board-meetings/shared', () => ({ firmAdmins: vi.fn(async () => []) }));

const repo = await import('./late-entries');
const { calls, resetDb, state } = await import('./test-db');

/** Late entries of a closed month: who may decide, and what each decision does (owner, 7 Dec 2026). */

const REQUEST = '33333333-3333-4333-8333-333333333333';
const BOOK = '11111111-1111-4111-8111-111111111111';
const book = { id: BOOK, orgName: 'Acme', managerUserId: 'mgr', engagementId: null, settings: {} };
const item = (key: string, status = 'pending') => ({ key, kind: 'head', label: key, group: 'Overhead', before: 100, after: 140, change: 40, status });
const request = (over: Record<string, unknown> = {}) => ({
  id: REQUEST,
  bookId: BOOK,
  monthId: 'm1',
  items: [item('head:rent'), item('head:audit')],
  reason: 'Invoice came late',
  status: 'pending',
  requestedBy: 'lead',
  requestedByName: 'Lead',
  requestedAt: new Date('2027-01-08'),
  decidedBy: null,
  decidedByName: '',
  decidedAt: null,
  ...over,
});
const admin = { userId: 'adm', role: 'admin', email: 'a@x', name: 'Admin' };
const manager = { userId: 'mgr', role: 'manager', email: 'm@x', name: 'Manager' };

beforeEach(() => {
  resetDb();
  vi.clearAllMocks();
});

describe('decideLateRequest', () => {
  it('an admin decides each item; items left out stay pending, and the lead hears', async () => {
    state.results = [
      [request()], // the request
      [book], // scopedBook
      [request({ items: [item('head:rent', 'approved'), item('head:audit')] })], // update … returning
      [{ id: 'm1', month: '2026-12-01' }], // the month
      [{ id: 'lead', email: 'lead@x', name: 'Lead' }], // the requester
      [{ id: 'lead', role: 'intern' }], // the requester's role, for the link
    ];
    const out = await repo.decideLateRequest(admin as never, REQUEST, { 'head:rent': 'approved' });
    const update = calls.find((c) => c.op === 'update')!;
    expect((update.set as { items: Array<{ key: string; status: string }>; status: string }).items.map((i) => [i.key, i.status])).toEqual([
      ['head:rent', 'approved'],
      ['head:audit', 'pending'],
    ]);
    expect((update.set as { status: string }).status).toBe('pending');
    expect(out.id).toBe(REQUEST);
    expect(notifications.createNotificationsForUsers).toHaveBeenCalledWith([expect.objectContaining({ userId: 'lead', kind: 'mis.late_entries', href: expect.stringContaining('/app/lead/mis?') })]);
    expect(email.sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'lead@x', purpose: 'mis.late_entries' }));
  });

  it('marks the request decided once no item is pending', async () => {
    state.results = [[request()], [book], [request({ status: 'decided' })], [{ id: 'm1', month: '2026-12-01' }], [], []];
    await repo.decideLateRequest(admin as never, REQUEST, { 'head:rent': 'approved', 'head:audit': 'rejected' });
    expect((calls.find((c) => c.op === 'update')!.set as { status: string }).status).toBe('decided');
  });

  it('the book’s own manager who is not on the MIS team cannot decide', async () => {
    state.results = [[request()], [book], []];
    await expect(repo.decideLateRequest(manager as never, REQUEST, { 'head:rent': 'approved' })).rejects.toMatchObject({ status: 403, code: 'admin_only' });
    expect(calls.some((c) => c.op === 'update')).toBe(false);
  });

  it('an unknown request is not found, without a query', async () => {
    await expect(repo.decideLateRequest(admin as never, 'nope', {})).rejects.toMatchObject({ status: 404 });
    expect(calls).toHaveLength(0);
  });
});

describe('ensureClosed', () => {
  it('does nothing before the close or for a month before the rule', async () => {
    expect(await repo.ensureClosed(book as never, { id: 'm1', month: '2026-11-01', closedSnapshot: null, closedAt: null } as never)).toBeNull();
    expect(await repo.ensureClosed(book as never, { id: 'm1', month: '2026-12-01', closedSnapshot: null, closedAt: null } as never, new Date('2027-01-05T12:00:00Z'))).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('keeps a month frozen once it is', async () => {
    const snap = { month: '2026-12' };
    const at = new Date('2027-01-06');
    expect(await repo.ensureClosed(book as never, { id: 'm1', month: '2026-12-01', closedSnapshot: snap, closedAt: at } as never, new Date('2027-02-01'))).toEqual({ snapshot: snap, closedAt: at });
    expect(calls).toHaveLength(0);
  });
});
