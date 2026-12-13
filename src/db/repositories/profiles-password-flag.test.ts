import { beforeEach, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import type { AuthContext } from '@/auth/guards';

/**
 * Audit I-058: an account made with a temporary password must change it at first sign-in, and
 * changing the own password clears that flag. The new password follows `src/lib/password/policy.ts`.
 */

type Call = { op: string; set?: Record<string, unknown>; values?: Record<string, unknown> };
const calls: Call[] = [];
let results: unknown[][] = [];

function chain(call: Call): unknown {
  const c: Record<string, unknown> = {
    from: () => c,
    limit: () => c,
    returning: () => c,
    where: () => c,
    values: (v: Record<string, unknown>) => {
      call.values = v;
      return c;
    },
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
const ME = '11111111-1111-4111-8111-111111111111';
const admin: AuthContext = { userId: ME, email: 'admin@sbc.in', name: 'Admin', role: 'admin' };
const created = { id: 'new-id', email: 'new@sbc.in', name: 'New', internId: 'i1', clientId: 'c1' };

beforeEach(() => {
  calls.length = 0;
  results = [];
});

const inserted = () => calls.find((c) => c.op === 'insert')?.values;

describe('accounts made with a temporary password', () => {
  it('a new project lead must change the password', async () => {
    results = [[], [created]];
    await repo.createInternProfile(admin, { email: 'new@sbc.in', password: 'SBC@2026' });
    expect(inserted()).toMatchObject({ mustChangePassword: true });
  });

  it('a new client must change the password', async () => {
    results = [[], [created]];
    await repo.createClientProfile(admin, { email: 'new@sbc.in', password: 'SBC@2026' });
    expect(inserted()).toMatchObject({ mustChangePassword: true });
  });

  it('a firm admin can create another firm admin (owner decision, 13 Dec 2026), and it must change the password', async () => {
    results = [[], [created]];
    await repo.createAdminProfile(admin, { email: 'new@sbc.in', password: 'SBC@2026' });
    expect(inserted()).toMatchObject({ mustChangePassword: true, role: 'admin' });
  });

  it('a project manager cannot create a firm admin', async () => {
    await expect(repo.createAdminProfile({ ...admin, role: 'manager' }, { email: 'new@sbc.in', password: 'SBC@2026' })).rejects.toThrow('only_admins_create_admins');
  });

  it('a new admin and a new project manager must change the password', async () => {
    results = [[], [created]];
    // The super admin also creates a firm admin.
    await repo.createAdminProfile({ ...admin, role: 'super_admin' }, { email: 'new@sbc.in', password: 'SBC@2026' });
    expect(inserted()).toMatchObject({ mustChangePassword: true });
    calls.length = 0;
    results = [[], [created]];
    await repo.createManagerProfile(admin, { email: 'new@sbc.in', password: 'SBC@2026' });
    expect(inserted()).toMatchObject({ mustChangePassword: true });
  });
});

describe('updateOwnPassword', () => {
  const current = 'SBC@2026';
  const hashRow = async () => [{ passwordHash: await bcrypt.hash(current, 4) }];

  it('saves a new bcrypt hash and clears the flag', async () => {
    results = [await hashRow(), []];
    expect(await repo.updateOwnPassword(admin, current, 'river-lamp-orange-42')).toBe('ok');
    const update = calls.find((c) => c.op === 'update')!;
    expect(update.set).toMatchObject({ mustChangePassword: false });
    expect(await bcrypt.compare('river-lamp-orange-42', String(update.set?.passwordHash))).toBe(true);
  });

  it('refuses a wrong current password and keeps the flag', async () => {
    results = [await hashRow()];
    expect(await repo.updateOwnPassword(admin, 'wrong-password', 'river-lamp-orange-42')).toBe('invalid_credentials');
    expect(calls.some((c) => c.op === 'update')).toBe(false);
  });

  it('refuses a weak new password before it reads the account', async () => {
    expect(await repo.updateOwnPassword(admin, current, 'short')).toBe('password_too_short');
    expect(await repo.updateOwnPassword(admin, 'old-password-77', 'old-password-77')).toBe('password_same_as_current');
    expect(await repo.updateOwnPassword(admin, 'old-password-77', 'sbc@2026   ')).toBe('password_is_temporary');
    expect(calls).toHaveLength(0);
  });
});
