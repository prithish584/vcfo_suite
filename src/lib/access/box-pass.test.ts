import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { keyForApiRequest } from './paths';
import { defaultKeysFor, levelCapFor, parseAccessKey, type AccessLevel } from './catalog';
import { BOX_PASS_MODULES, boxPasses } from './box-pass';

describe('boxPasses (Zoho profiles, Z4)', () => {
  it('opens a role guard when the profile holds the box of an open module', () => {
    expect(boxPasses({ role: 'intern', access: ['growth.view'] }, 'growth.view', '/api/super/growth/prospects')).toBe(true);
    expect(boxPasses({ role: 'manager', access: ['agent_results.view'] }, 'agent_results.view', '/api/agent-results')).toBe(true);
    expect(boxPasses({ role: 'intern', access: ['announcements.edit'] }, 'announcements.edit', '/api/announcements')).toBe(true);
  });

  it('stays shut without the box, for a capped module, for an excluded path or outside the staff roles', () => {
    expect(boxPasses({ role: 'intern', access: [] }, 'growth.view', '/api/super/growth/prospects')).toBe(false);
    expect(boxPasses({ role: 'manager', access: ['people.delete'] }, 'people.delete', '/api/people/x1')).toBe(false);
    expect(boxPasses({ role: 'manager', access: ['firm_settings.edit'] }, 'firm_settings.edit', '/api/firm-settings')).toBe(false);
    expect(boxPasses({ role: 'intern', access: ['onboarding.edit'] }, 'onboarding.edit', '/api/onboarding/bulk')).toBe(false);
    expect(boxPasses({ role: 'intern', access: ['onboarding.edit'] }, 'onboarding.edit', '/api/onboarding/bulk/preview')).toBe(false);
    expect(boxPasses({ role: 'client', access: ['growth.view'] }, 'growth.view', '/api/super/growth/prospects')).toBe(false);
    expect(boxPasses({ role: 'intern', access: ['growth.view'] }, null, '/api/super/growth/prospects')).toBe(false);
    expect(boxPasses(null, 'growth.view', '/api/super/growth/prospects')).toBe(false);
  });

  it('only lists modules that are open to every role', () => {
    for (const id of BOX_PASS_MODULES) {
      const key = `${id}.view`;
      const parsed = parseAccessKey(key);
      expect(parsed, key).not.toBeNull();
      expect(levelCapFor(parsed!.module, 'view'), key).toBe('intern');
    }
  });
});

/**
 * Day-one parity: for every API route whose role guard a box can open, each role that holds the box
 * by default must already pass the role guard today. Otherwise the default profiles would quietly
 * give a role more than it had before Z4.
 */
describe('day-one parity of the box pass', () => {
  const files = execSync("grep -rlE 'require(Admin|AdminOrManager|AnyRole|Role|Staff)\\(' app/api", { encoding: 'utf8' })
    .trim()
    .split('\n')
    .filter(Boolean);
  const defaults: Record<'intern' | 'manager', Set<string>> = {
    intern: new Set(defaultKeysFor('intern')),
    manager: new Set(defaultKeysFor('manager')),
  };

  function allowedRoles(body: string): string[] | null {
    if (/requireAdmin\(/.test(body)) return ['admin'];
    if (/requireAdminOrManager\(/.test(body)) return ['admin', 'manager'];
    if (/requireStaff\(/.test(body)) return ['admin', 'manager', 'intern'];
    const r = body.match(/requireAnyRole\(([^)]*)\)/) ?? body.match(/requireRole\(([^)]*)\)/);
    if (!r) return null;
    if (/\.\.\./.test(r[1])) return ['admin', 'manager', 'intern'];
    return [...r[1].matchAll(/'(\w+)'/g)].map((x) => x[1]);
  }

  it('finds role-guarded routes to check', () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it('no default profile gains a route through the box pass', () => {
    const gains: string[] = [];
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      const path = '/' + f.replace(/^app\//, '').replace(/\/route\.ts$/, '').replace(/\[[^\]]+\]/g, 'x1');
      for (const part of src.split(/export async function /).slice(1)) {
        const method = part.match(/^(GET|POST|PUT|PATCH|DELETE)\b/)?.[1];
        if (!method) continue;
        const allowed = allowedRoles(part.slice(0, 1500));
        if (!allowed) continue;
        const key = keyForApiRequest(path, method);
        for (const level of ['intern', 'manager'] as const satisfies readonly AccessLevel[]) {
          if (allowed.includes(level)) continue;
          if (!defaults[level].has(key ?? '')) continue;
          if (boxPasses({ role: level, access: [...defaults[level]] }, key, path)) gains.push(`${level} ${method} ${path} (${key})`);
        }
      }
    }
    expect(gains).toEqual([]);
  });
});
