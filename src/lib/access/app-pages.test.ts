import { readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_PAGES, shortAppPathTarget } from './app-pages';
import { proxyRedirect } from '@/lib/proxy-routes';

/** One set of web addresses (docs/specs/access-control/ONE-APP.md). */

function pagesUnder(dir: string, prefix: string[] = []): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === 'page.tsx' && prefix.length > 0) out.push(prefix.join('/'));
    else if (statSync(p).isDirectory()) out.push(...pagesUnder(p, [...prefix, name]));
  }
  return out;
}

function segmentsOf(base: string): string[] {
  const dir = join(process.cwd(), 'app', 'app', base);
  return pagesUnder(dir)
    .filter((route) => !(base === 'super' && (route === 'practice' || route.startsWith('practice/'))))
    .sort();
}

describe('short addresses', () => {
  it('lists exactly the page folders under each workspace', () => {
    for (const base of Object.keys(APP_PAGES)) {
      expect(existsSync(join(process.cwd(), 'app', 'app', base)), base).toBe(true);
      expect([...APP_PAGES[base]!].sort(), base).toEqual(segmentsOf(base));
    }
  });

  it('opens a page in the person own workspace', () => {
    expect(shortAppPathTarget('/app/mis', 'intern')).toBe('/app/lead/mis');
    expect(shortAppPathTarget('/app/mis', 'admin')).toBe('/app/admin/mis');
    expect(shortAppPathTarget('/app/mis', 'manager')).toBe('/app/manager/mis');
    expect(shortAppPathTarget('/app/mis', 'super_admin')).toBe('/app/super/practice/mis');
    expect(shortAppPathTarget('/app/mail', 'super_admin')).toBe('/app/admin/mail');
    expect(shortAppPathTarget('/app/engagements/e1', 'intern')).toBe('/app/lead/engagements/e1');
    // The super admin's practice folder has no calendar under compliances, so the firm one opens.
    expect(shortAppPathTarget('/app/compliances/calendar', 'super_admin')).toBe('/app/admin/compliances/calendar');
  });

  it('knows the words that differ by workspace', () => {
    expect(shortAppPathTarget('/app', 'intern')).toBe('/app/lead/today');
    expect(shortAppPathTarget('/app/home', 'admin')).toBe('/app/admin/dashboard');
    expect(shortAppPathTarget('/app/today', 'client')).toBe('/app/client/overview');
    expect(shortAppPathTarget('/app/work', 'intern')).toBe('/app/lead/tasks');
    expect(shortAppPathTarget('/app/clients', 'manager')).toBe('/app/manager/projects');
    expect(shortAppPathTarget('/app/clients', 'intern')).toBe('/app/lead/clients');
    expect(shortAppPathTarget('/app/documents', 'admin')).toBe('/app/admin/vault');
    expect(shortAppPathTarget('/app/documents', 'client')).toBe('/app/client/documents');
  });

  it('leaves role addresses, unknown pages, partners and signed-out visitors alone', () => {
    expect(shortAppPathTarget('/app/admin/mis', 'admin')).toBeNull();
    expect(shortAppPathTarget('/app/intern/today', 'intern')).toBeNull();
    expect(shortAppPathTarget('/app/no-such-page', 'admin')).toBeNull();
    expect(shortAppPathTarget('/app/growth', 'admin')).toBeNull();
    expect(shortAppPathTarget('/app/mis', 'partner')).toBeNull();
    expect(shortAppPathTarget('/app/mis', null)).toBeNull();
  });

  it('is used by the proxy, keeping the query', () => {
    expect(proxyRedirect('/app/mis', '?book=b1', 'intern')).toBe('/app/lead/mis?book=b1');
    expect(proxyRedirect('/app/mis', '', null)).toBe('/login?next=%2Fapp%2Fmis');
    expect(proxyRedirect('/app/admin/mis', '', 'intern')).toBe('/app/lead/today');
  });
});
