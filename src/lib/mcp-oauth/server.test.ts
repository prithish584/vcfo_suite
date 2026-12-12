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

  it('refuses clients, partners, developers, demo logins, view-as and staff without Ask VCFO', () => {
    expect(mayUseLink(null)).toBe(false);
    expect(mayUseLink({ ...base, role: 'client', clientId: 'c1' })).toBe(false);
    expect(mayUseLink({ ...base, role: 'partner' })).toBe(false);
    expect(mayUseLink({ ...base, role: 'developer' })).toBe(false);
    expect(mayUseLink({ ...base, role: 'manager', access: ['ask.view'], demo: true })).toBe(false);
    expect(mayUseLink({ ...base, role: 'manager', access: ['ask.view'], viewAs: { userId: 'x', name: 'X', email: 'x@sbc.test', role: 'admin' } })).toBe(false);
    expect(mayUseLink({ ...base, role: 'manager', access: ['mis.view'] })).toBe(false);
  });
});
