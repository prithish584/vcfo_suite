import { describe, expect, it } from 'vitest';
import {
  postLoginPath,
  roleHomePath,
  roleNotificationsPath,
  roleProfilePath,
  roleSettingsPath,
  staffSharedBasePath,
} from './auth-routes';

describe('roleProfilePath', () => {
  it('sends every role to its own profile page', () => {
    expect(roleProfilePath('admin')).toBe('/app/admin/profile');
    expect(roleProfilePath('manager')).toBe('/app/manager/profile');
    expect(roleProfilePath('intern')).toBe('/app/lead/profile');
    expect(roleProfilePath('super_admin')).toBe('/app/super/profile');
    expect(roleProfilePath('client')).toBe('/app/client/profile');
    expect(roleProfilePath('developer')).toBe('/app/dev/profile');
    expect(roleProfilePath('partner')).toBe('/receivables/account');
  });
});

describe('client partner paths', () => {
  it('keeps a partner on the receivables pages', () => {
    expect(roleHomePath('partner')).toBe('/receivables');
    expect(roleNotificationsPath('partner')).toBe('/receivables');
    expect(roleSettingsPath('partner')).toBe('/receivables/account');
  });
});

describe('postLoginPath', () => {
  it('returns to the receivables manager area', () => {
    expect(postLoginPath('manager', '/receivables/manager')).toBe('/receivables/manager');
    expect(postLoginPath('admin', '/receivables/manager/partners')).toBe('/receivables/manager/partners');
  });

  it('returns staff and partners to a shared view', () => {
    const view = '/receivables/s/AbCdEfGhIjKlMnOpQrStUvWxYz012-_9';
    expect(postLoginPath('manager', view)).toBe(view);
    expect(postLoginPath('super_admin', view)).toBe(view);
    expect(postLoginPath('partner', view)).toBe(view);
    expect(postLoginPath('manager', `${view}/x`)).toBe('/app/manager/dashboard');
    expect(postLoginPath('manager', '/receivables/s/short')).toBe('/app/manager/dashboard');
    expect(postLoginPath('manager', '//evil.example/receivables/s/AbCdEfGhIjKlMnOpQrStUvWxYz012-_9')).toBe('/app/manager/dashboard');
  });

  it('returns staff, but not a client, to an Ask VCFO answer page', () => {
    const page = '/ask/answer/0b7f3c1e-2d4a-4e8b-9c51-6a7d8e9f0a1b';
    expect(postLoginPath('manager', page)).toBe(page);
    expect(postLoginPath('client', page)).toBe('/app/client/overview');
    expect(postLoginPath('manager', `${page}/x`)).toBe('/app/manager/dashboard');
  });

  it('ignores every other next and falls back to the role home', () => {
    expect(postLoginPath('manager', null)).toBe('/app/manager/dashboard');
    expect(postLoginPath('manager', 'https://evil.example/receivables/manager')).toBe('/app/manager/dashboard');
    expect(postLoginPath('manager', '//evil.example/receivables/manager')).toBe('/app/manager/dashboard');
    expect(postLoginPath('manager', '/receivables/managerx')).toBe('/app/manager/dashboard');
    expect(postLoginPath('client', '/app/admin/dashboard')).toBe('/app/client/overview');
  });
});

describe('postLoginPath for a client partner', () => {
  it('honours a partner page as next, with its query', () => {
    expect(postLoginPath('partner', '/receivables')).toBe('/receivables');
    expect(postLoginPath('partner', '/receivables?invoice=0b6f-12ab')).toBe('/receivables?invoice=0b6f-12ab');
    expect(postLoginPath('partner', '/receivables/account')).toBe('/receivables/account');
  });

  it('always lands a partner in /receivables, never in /app or the manager area', () => {
    expect(postLoginPath('partner', null)).toBe('/receivables');
    expect(postLoginPath('partner', '/app/client/overview')).toBe('/receivables');
    expect(postLoginPath('partner', '/receivables/manager')).toBe('/receivables');
    expect(postLoginPath('partner', '/receivables/manager/partners')).toBe('/receivables');
    expect(postLoginPath('partner', '/receivables/login')).toBe('/receivables');
    expect(postLoginPath('partner', '/receivables//evil.example')).toBe('/receivables');
    expect(postLoginPath('partner', 'https://evil.example/receivables')).toBe('/receivables');
    expect(postLoginPath('partner', '/receivablesx')).toBe('/receivables');
  });

  it('does not send staff to the partner pages', () => {
    expect(postLoginPath('manager', '/receivables')).toBe('/app/manager/dashboard');
  });
  it('sends staff back to the MCP sign-in consent page with its plain query, and nobody else', () => {
    const page = '/oauth/authorize?response_type=code&client_id=eyJ.abc_-&redirect_uri=https%3A%2F%2Fclaude.ai%2Fapi%2Fmcp%2Fauth_callback&state=x~y';
    expect(postLoginPath('manager', page)).toBe(page);
    expect(postLoginPath('intern', page)).toBe(page);
    expect(postLoginPath('client', page)).toBe('/app/client/overview');
    expect(postLoginPath('partner', page)).toBe('/receivables');
    expect(postLoginPath('manager', '/oauth/authorize?a=1#x')).toBe('/app/manager/dashboard');
    expect(postLoginPath('manager', '/oauth/authorize?next=//evil.example')).toBe('/app/manager/dashboard');
    expect(postLoginPath('manager', '//evil.example/oauth/authorize?a=1')).toBe('/app/manager/dashboard');
    expect(postLoginPath('manager', '/oauth/authorizex?a=1')).toBe('/app/manager/dashboard');
    expect(postLoginPath('manager', '/oauth/authorize/x?a=1')).toBe('/app/manager/dashboard');
  });
});

describe('staffSharedBasePath', () => {
  it('sends the super admin to the firm admin pages that have no /app/super copy', () => {
    expect(staffSharedBasePath('/app/super')).toBe('/app/admin');
    expect(staffSharedBasePath('/app/admin')).toBe('/app/admin');
    expect(staffSharedBasePath('/app/manager')).toBe('/app/manager');
  });
});
