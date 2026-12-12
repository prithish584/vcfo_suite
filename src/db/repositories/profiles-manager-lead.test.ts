import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

/**
 * Roles plus (owner Q7): a manager can also be the lead on a client. The lead picker lists
 * managers (all of them for firm admins, only themselves for a manager), and picking a manager
 * who has no lead key yet gives them one, so lead ownership works on the same keys.
 */

type Call = { op: string; set?: Record<string, unknown> };
const calls: Call[] = [];
let results: unknown[][] = [];

function chain(call: Call): unknown {
  const c: Record<string, unknown> = {
    from: () => c,
    where: () => c,
    orderBy: () => c,
    limit: () => c,
    returning: () => c,
    set: (v: Record<string, unknown>) => {
      call.set = v;
      return c;
    },
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(results.shift() ?? []).then(res, rej),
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

vi.mock('server-only', () => ({}));
vi.mock('@/db/client', () => ({ db: { select: op('select'), insert: op('insert'), update: op('update') } }));
vi.mock('@/db/repositories/audit-events', () => ({ recordAuditEvent: vi.fn() }));
vi.mock('@/db/repositories/notification-prefs', () => ({ systemGetWhatsAppGatePrefs: vi.fn() }));

const repo = await import('@/db/repositories/profiles');

const MGR = '22222222-2222-4222-8222-222222222222';
const OTHER_MGR = '33333333-3333-4333-8333-333333333333';
const ctx = (role: AuthContext['role'], userId = 'u-1'): AuthContext => ({ userId, email: 'x@sbc.in', name: 'X', role });
const people = [
  { id: 'l-1', name: 'Lead One', email: 'l1@x', role: 'intern', status: 'active', internId: 'i-1', reportsToManagerId: MGR },
  { id: MGR, name: 'Mona Manager', email: 'm@x', role: 'manager', status: 'active', internId: null, reportsToManagerId: null },
  { id: OTHER_MGR, name: 'Omar Manager', email: 'o@x', role: 'manager', status: 'active', internId: 'i-9', reportsToManagerId: null },
  { id: 'm-off', name: 'Old Manager', email: 'old@x', role: 'manager', status: 'disabled', internId: null, reportsToManagerId: null },
];

beforeEach(() => {
  calls.length = 0;
  results = [];
});

describe('lead picker lists managers', () => {
  it('shows every active manager to a firm admin, keyed by their lead key or profile id', async () => {
    results = [people];
    const out = await repo.listInternOptions(ctx('admin'));
    expect(out.map((o) => [o.id, o.isManager ?? false])).toEqual([
      ['i-1', false],
      [MGR, true],
      ['i-9', true],
    ]);
  });

  it('shows a manager only themselves among managers', async () => {
    results = [people];
    const out = await repo.listInternOptions(ctx('manager', MGR));
    expect(out.map((o) => o.id)).toEqual(['i-1', MGR]);
  });
});

describe('picking a manager as lead', () => {
  it('gives a manager with no lead key a new one', async () => {
    results = [[], [{ id: MGR, internId: null, role: 'manager' }], [{ internId: 'i-new' }]];
    await expect(repo.resolveInternScopingId(MGR)).resolves.toBe('i-new');
    const write = calls.find((c) => c.op === 'update');
    expect(write?.set).toMatchObject({ internId: expect.stringMatching(/^i/) });
  });

  it('keeps an existing lead key and writes nothing', async () => {
    results = [[{ id: OTHER_MGR, internId: 'i-9' }]];
    await expect(repo.resolveInternScopingId('i-9')).resolves.toBe('i-9');
    expect(calls.some((c) => c.op === 'update')).toBe(false);
  });

  it('reads back the key another request wrote first', async () => {
    results = [[], [{ id: MGR, internId: null, role: 'manager' }], [], [{ internId: 'i-race' }]];
    await expect(repo.resolveInternScopingId(MGR)).resolves.toBe('i-race');
  });
});
