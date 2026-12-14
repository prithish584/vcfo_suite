import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Roles plus (owner Q4): the view-as cookie and who may view as whom. */
vi.mock('server-only', () => ({}));

const { signViewAs, verifyViewAs } = await import('./view-as');
const { mayViewAs, readViewAsPayload, viewAsRoleForRouting, VIEW_AS_TTL_MS } = await import('./view-as-cookie');
const { proxyRedirect } = await import('@/lib/proxy-routes');

const ADMIN = { id: 'admin-1', role: 'admin' };

beforeEach(() => {
  vi.stubEnv('AUTH_SECRET', 'test-secret-for-view-as');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('who may view as whom', () => {
  it('lets a firm admin view managers and leads, and the super admin also admins', () => {
    expect(mayViewAs('admin', 'manager')).toBe(true);
    expect(mayViewAs('admin', 'intern')).toBe(true);
    expect(mayViewAs('admin', 'admin')).toBe(false);
    expect(mayViewAs('super_admin', 'admin')).toBe(true);
  });

  it('never the super admin, a client, a partner or a developer, and never for a manager or lead', () => {
    for (const target of ['super_admin', 'client', 'partner', 'developer']) {
      expect(mayViewAs('super_admin', target)).toBe(false);
      expect(mayViewAs('admin', target)).toBe(false);
    }
    expect(mayViewAs('manager', 'intern')).toBe(false);
    expect(mayViewAs('intern', 'intern')).toBe(false);
  });
});

describe('the signed cookie', () => {
  it('checks out for the admin who made it, before it expires', () => {
    const { value, expiresAt } = signViewAs({ by: 'admin-1', target: 'lead-1', role: 'intern' }, 1_000);
    expect(expiresAt).toBe(1_000 + VIEW_AS_TTL_MS);
    expect(verifyViewAs(value, ADMIN, 2_000)).toMatchObject({ b: 'admin-1', t: 'lead-1', r: 'intern' });
  });

  it('is refused for another admin, after expiry, or once changed by hand', () => {
    const { value } = signViewAs({ by: 'admin-1', target: 'lead-1', role: 'intern' }, 1_000);
    expect(verifyViewAs(value, { id: 'admin-2', role: 'admin' }, 2_000)).toBeNull();
    expect(verifyViewAs(value, ADMIN, 1_000 + VIEW_AS_TTL_MS + 1)).toBeNull();
    const [payload, sig] = value.split('.');
    const forged = Buffer.from(JSON.stringify({ ...readViewAsPayload(value), r: 'admin' })).toString('base64url');
    expect(verifyViewAs(`${forged}.${sig}`, { id: 'admin-1', role: 'super_admin' }, 2_000)).toBeNull();
    expect(verifyViewAs(`${payload}.x${sig}`, ADMIN, 2_000)).toBeNull();
    expect(verifyViewAs('nonsense', ADMIN, 2_000)).toBeNull();
  });

  it('is refused when the role it names is not viewable by this viewer', () => {
    const { value } = signViewAs({ by: 'admin-1', target: 'adm-2', role: 'admin' }, 1_000);
    expect(verifyViewAs(value, ADMIN, 2_000)).toBeNull();
  });

  it('is refused when old secrets do not match', () => {
    const { value } = signViewAs({ by: 'admin-1', target: 'lead-1', role: 'intern' }, 1_000);
    vi.stubEnv('AUTH_SECRET', 'another-secret');
    expect(verifyViewAs(value, ADMIN, 2_000)).toBeNull();
  });
});

describe('routing while viewing as someone', () => {
  it('reads the viewed role for an admin session only, and not after expiry', () => {
    const { value } = signViewAs({ by: 'admin-1', target: 'lead-1', role: 'intern' }, 1_000);
    expect(viewAsRoleForRouting(value, 'admin', 2_000)).toBe('intern');
    expect(viewAsRoleForRouting(value, 'manager', 2_000)).toBeNull();
    expect(viewAsRoleForRouting(value, 'admin', 1_000 + VIEW_AS_TTL_MS + 1)).toBeNull();
    expect(viewAsRoleForRouting(undefined, 'admin')).toBeNull();
  });

  it('lets the admin into the viewed workspace and sends the home page there', () => {
    expect(proxyRedirect('/app/lead', '', 'admin')).toBe('/app/admin/dashboard');
    expect(proxyRedirect('/app/lead', '', 'admin', { viewAsRole: 'intern' })).toBeNull();
    expect(proxyRedirect('/', '', 'admin', { viewAsRole: 'intern' })).toMatch(/^\/app\/lead/);
    // Only that one workspace, not every one.
    expect(proxyRedirect('/app/manager', '', 'admin', { viewAsRole: 'intern' })).toBe('/app/admin/dashboard');
  });
});
