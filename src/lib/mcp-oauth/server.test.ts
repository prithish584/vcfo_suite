import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/auth/guards', () => ({ systemTokenContext: vi.fn() }));
vi.mock('@/db/repositories/audit-events', () => ({ recordAuditEvent: vi.fn() }));
vi.mock('@/db/repositories/user-sessions', () => ({ systemCreateUserSession: vi.fn() }));

const { mayUseLink } = await import('./server');

const base = { userId: 'u', email: 'a@sbc.test', name: 'A' };

describe('who may use the MCP link', () => {
  it('lets staff with Ask VCFO in, and the super admin always', () => {
    expect(mayUseLink({ ...base, role: 'manager', access: ['ask.view'] })).toBe(true);
    expect(mayUseLink({ ...base, role: 'intern', internId: 'L1', access: ['ask.view', 'mis.view'] })).toBe(true);
    expect(mayUseLink({ ...base, role: 'super_admin', access: [] })).toBe(true);
  });

  it('lets a client login in on the sign-in path only, and only with its client', () => {
    const client = { ...base, role: 'client' as const, clientId: 'c1' };
    expect(mayUseLink(client, { clients: true })).toBe(true);
    expect(mayUseLink(client)).toBe(false);
    expect(mayUseLink({ ...base, role: 'client' }, { clients: true })).toBe(false);
    expect(mayUseLink({ ...client, demo: true }, { clients: true })).toBe(false);
    expect(mayUseLink({ ...base, role: 'partner' }, { clients: true })).toBe(false);
    expect(mayUseLink({ ...base, role: 'developer' }, { clients: true })).toBe(false);
  });

  it('refuses clients on the shared key, partners, developers, demo logins, view-as and staff without Ask VCFO', () => {
    expect(mayUseLink(null)).toBe(false);
    expect(mayUseLink({ ...base, role: 'client', clientId: 'c1' })).toBe(false);
    expect(mayUseLink({ ...base, role: 'partner' })).toBe(false);
    expect(mayUseLink({ ...base, role: 'developer' })).toBe(false);
    expect(mayUseLink({ ...base, role: 'manager', access: ['ask.view'], demo: true })).toBe(false);
    expect(mayUseLink({ ...base, role: 'manager', access: ['ask.view'], viewAs: { userId: 'x', name: 'X', email: 'x@sbc.test', role: 'admin' } })).toBe(false);
    expect(mayUseLink({ ...base, role: 'manager', access: ['mis.view'] })).toBe(false);
  });
});
