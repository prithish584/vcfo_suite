import { describe, expect, it } from 'vitest';
import { pagesForRole, pagesText, resolvePagePath } from './pages';

describe('pagesForRole', () => {
  it('lists the filings page with its range options for an admin', () => {
    const pages = pagesForRole('admin');
    const filings = pages.find((p) => p.path === '/app/compliances/filings');
    expect(filings?.params).toContain('this_month');
    expect(pages.every((p) => !p.path.includes('['))).toBe(true);
  });

  it('gives no pages to an unknown role', () => {
    expect(pagesForRole('nobody')).toEqual([]);
    expect(pagesText(null)).toMatch(/No pages/);
  });
});

describe('resolvePagePath', () => {
  it('turns a short address into the role address and keeps the options', () => {
    expect(resolvePagePath('/app/compliances/filings?range=this_month', 'admin')).toEqual({
      ok: true,
      href: '/app/admin/compliances/filings?range=this_month',
    });
  });

  it('accepts the role own address', () => {
    expect(resolvePagePath('/app/admin/compliances/filings', 'admin')).toMatchObject({ ok: true });
  });

  it.each(['https://evil.example/app/x', '//evil.example/app', 'javascript:alert(1)', '/app/../api/x', '/api/ask', '/app/%2e%2e/x', ''])('refuses %s', (path) => {
    expect(resolvePagePath(path, 'admin').ok).toBe(false);
  });

  it('refuses another role workspace', () => {
    expect(resolvePagePath('/app/super/agents', 'admin').ok).toBe(false);
    expect(resolvePagePath('/app/admin/compliances/filings', 'client').ok).toBe(false);
  });

  it('refuses a page the role does not have', () => {
    expect(resolvePagePath('/app/firm-settings', 'client').ok).toBe(false);
  });
});
