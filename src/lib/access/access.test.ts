import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ACCESS_MODULES,
  ALL_ACCESS_KEYS,
  defaultKeysFor,
  isAccessKey,
  levelAllows,
  parseAccessKey,
} from './catalog';
import { holdsBox, can, canOpen, effectiveAccess, normaliseKeys, overridesFor } from './effective';
import { FIELD_LOCKS, stripMisSnapshot } from './fields';
import type { MisSnapshot } from '@/lib/mis/model';
import { keyForApiRequest, moduleForAppPath } from './paths';

describe('Create box (Zoho profiles, Z1)', () => {
  it('gives every module with Edit a Create box at the same level, except one-page settings', () => {
    for (const m of ACCESS_MODULES) {
      if (!m.actions.edit) expect(m.actions.create, m.id).toBeUndefined();
      else if (m.noCreate) expect(m.actions.create, m.id).toBeUndefined();
      else expect(m.actions.create, m.id).toBe(m.actions.edit);
    }
    for (const id of ['firm_settings', 'integrations', 'agent_settings']) expect(ACCESS_MODULES.find((m) => m.id === id)?.actions.create).toBeUndefined();
  });

  it('ticks Create by default exactly where Edit is ticked, so default profiles do not change', () => {
    for (const level of ['intern', 'manager', 'admin'] as const) {
      const keys = new Set(defaultKeysFor(level));
      for (const m of ACCESS_MODULES) {
        if (!m.actions.create) continue;
        expect(keys.has(`${m.id}.create`), `${level} ${m.id}`).toBe(keys.has(`${m.id}.edit`));
      }
    }
  });

  it('keeps create keys through normalising and brings View with them', () => {
    expect(normaliseKeys(['clients.create'], 'intern')).toEqual(['clients.view', 'clients.create']);
  });
});

describe('access catalog', () => {
  it('has unique module ids and unique page segments', () => {
    const ids = ACCESS_MODULES.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    const pages = ACCESS_MODULES.flatMap((m) => m.pages ?? []);
    expect(new Set(pages).size).toBe(pages.length);
  });

  it('only gives defaults the module has and the level may hold', () => {
    for (const m of ACCESS_MODULES) {
      for (const [level, actions] of Object.entries(m.defaults)) {
        for (const a of actions ?? []) {
          const min = m.actions[a];
          expect(min, `${m.id}.${a}`).toBeDefined();
          expect(levelAllows(level as 'intern', min!), `${m.id}.${a} for ${level}`).toBe(true);
        }
      }
    }
  });

  it('points every "needs" at a real key', () => {
    for (const m of ACCESS_MODULES) if (m.needs) expect(isAccessKey(m.needs), m.id).toBe(true);
  });

  it('parses keys and refuses unknown ones', () => {
    expect(parseAccessKey('mis.view')?.module.id).toBe('mis');
    expect(parseAccessKey('mis.fly')).toBeNull();
    expect(parseAccessKey('nothing.view')).toBeNull();
  });
});

describe('effectiveAccess', () => {
  it('gives the super admin every key', () => {
    expect(effectiveAccess({ role: 'super_admin', roleKeys: [] })).toEqual([...ALL_ACCESS_KEYS]);
  });

  it('returns null for roles outside the catalog', () => {
    for (const role of ['client', 'partner', 'developer']) expect(effectiveAccess({ role, roleKeys: null })).toBeNull();
  });

  it('uses the level defaults when the person has no access role', () => {
    expect(effectiveAccess({ role: 'intern', roleKeys: null })).toEqual(normaliseKeys(defaultKeysFor('intern'), 'intern'));
  });

  it('builds a custom "MIS viewer": role keys plus an extra, minus a removal', () => {
    const keys = effectiveAccess({
      role: 'intern',
      roleKeys: ['mis.view', 'mis_profitability.view', 'budgets.view'],
      added: ['receivables.export'],
      removed: ['budgets.view'],
    });
    expect(keys).toEqual(['mis.view', 'mis_profitability.view', 'receivables.view', 'receivables.export']);
  });

  it('drops keys the level cannot hold', () => {
    const keys = effectiveAccess({ role: 'intern', roleKeys: ['people.edit', 'firm_settings.edit', 'mis.view'] });
    expect(keys).toEqual(['mis.view']);
  });

  it('ignores unknown keys', () => {
    expect(effectiveAccess({ role: 'admin', roleKeys: ['root.all', 'mis.view'] })).toEqual(['mis.view']);
  });
});

describe('can', () => {
  it('lets the super admin do anything and refuses a staff holder with no keys', () => {
    expect(can({ role: 'super_admin' }, 'mis.view')).toBe(true);
    expect(can({ role: 'manager' }, 'mis.view')).toBe(false);
    expect(can({ role: 'manager', access: ['mis.view'] }, 'mis.view')).toBe(true);
    expect(can(null, 'mis.view')).toBe(false);
  });

  it('does not limit roles outside the catalog', () => {
    expect(can({ role: 'client' }, 'mis.view')).toBe(true);
  });

  it('opens a module with only an edit-type key', () => {
    expect(canOpen({ role: 'intern', access: ['email_templates.edit'] }, 'email_templates')).toBe(true);
    expect(canOpen({ role: 'intern', access: [] }, 'mis')).toBe(false);
  });
});

describe('overridesFor', () => {
  it('stores only the difference from the access role', () => {
    expect(overridesFor(['mis.view', 'receivables.view'], ['mis.view', 'budgets.view'], 'manager')).toEqual({
      added: ['receivables.view'],
      removed: ['budgets.view'],
    });
  });
});

describe('moduleForAppPath', () => {
  it.each([
    ['/app/lead/mis', 'mis'],
    ['/app/manager/mis/abc', 'mis'],
    ['/app/admin/firm-settings', 'firm_settings'],
    ['/app/super/practice/budgets', 'budgets'],
    ['/app/lead/engagements/x/step/3', 'clients'],
    ['/app/lead/today', null],
    ['/app/client/budgets', null],
    ['/app/dev/overview', null],
    ['/receivables', null],
  ])('%s -> %s', (path, moduleId) => {
    expect(moduleForAppPath(path)).toBe(moduleId);
  });
});

describe('keyForApiRequest', () => {
  it.each([
    ['/api/mis/books', 'GET', 'mis.view'],
    ['/api/mis/books/1/months/2026-04', 'PATCH', 'mis.edit'],
    ['/api/mis/books/1/export', 'GET', 'mis.export'],
    ['/api/mis/books/1/employees', 'GET', 'mis_salaries.view'],
    ['/api/mis/employees/9', 'DELETE', 'mis_salaries.edit'],
    ['/api/receivables/sheets', 'DELETE', 'receivables.delete'],
    ['/api/receivables/partner/me', 'GET', null],
    ['/api/engagements', 'GET', null],
    ['/api/engagements', 'POST', 'clients.create'],
    ['/api/engagements/abc', 'DELETE', 'clients.delete'],
    ['/api/engagements/abc/checklist', 'PATCH', 'incorporation.edit'],
    ['/api/engagements/abc/obligations', 'GET', 'compliances.view'],
    ['/api/announcements', 'GET', null],
    ['/api/announcements', 'POST', 'announcements.edit'],
    ['/api/ask/chat', 'POST', 'ask.view'],
    ['/api/ask/admin/documents', 'POST', 'ask_sources.edit'],
    ['/api/access/me', 'GET', null],
    ['/api/access/roles', 'POST', 'access.edit'],
    ['/api/firm-settings', 'GET', null],
    ['/api/firm-settings', 'PATCH', 'firm_settings.edit'],
    ['/api/firm-settings/integrations', 'GET', 'integrations.view'],
    ['/api/approvals', 'GET', 'approvals.view'],
    ['/api/live-browser/callback', 'POST', null],
    ['/api/live-browser/sessions', 'POST', 'agent_runs.edit'],
    ['/api/exports/audit-log', 'GET', 'audit_log.export'],
    ['/api/my-day', 'GET', null],
  ])('%s %s -> %s', (path, method, key) => {
    expect(keyForApiRequest(path, method)).toBe(key);
  });

  it('asks only for keys that exist', () => {
    const root = join(process.cwd(), 'app', 'api');
    const routes: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (name === 'route.ts') routes.push(full.slice(root.length, -'/route.ts'.length).replace(/\[[^\]]+\]/g, 'x'));
      }
    };
    walk(root);
    expect(routes.length).toBeGreaterThan(100);
    for (const r of routes) {
      for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) {
        const key = keyForApiRequest(`/api${r}`, method);
        if (key) expect(isAccessKey(key), `${method} /api${r} -> ${key}`).toBe(true);
      }
    }
  });
});

describe('toggleAccessKey', () => {
  it('ticks View with an edit-type box and the needed module', async () => {
    const { toggleAccessKey } = await import('./effective');
    expect(toggleAccessKey([], 'receivables.export', true)).toEqual(['receivables.view', 'receivables.export']);
    expect(toggleAccessKey([], 'mis_profitability.view', true)).toEqual(['mis.view', 'mis_profitability.view']);
  });

  it('clears the row and the modules that need it when View is unticked', async () => {
    const { toggleAccessKey } = await import('./effective');
    expect(toggleAccessKey(['mis.view', 'mis.edit', 'mis_profitability.view', 'budgets.view'], 'mis.view', false)).toEqual(['budgets.view']);
  });
});

describe('firm overview modules and field locks (docs/specs/access-control/ONE-APP.md, P2)', () => {
  it('gives the new modules to nobody by default, so day one is unchanged', () => {
    for (const id of ['firm_health', 'risks', 'growth', 'firm_reports']) {
      const m = ACCESS_MODULES.find((x) => x.id === id);
      expect(m, id).toBeDefined();
      expect(m!.defaults).toEqual({});
      for (const level of ['intern', 'manager', 'admin'] as const) {
        expect(defaultKeysFor(level).some((k) => k.startsWith(`${id}.`))).toBe(false);
      }
    }
  });

  it('maps the overview and growth APIs to their keys', () => {
    expect(keyForApiRequest('/api/super/overview', 'GET')).toBe('firm_health.view');
    expect(keyForApiRequest('/api/super/insights', 'GET')).toBe('firm_health.view');
    expect(keyForApiRequest('/api/super/growth/prospects', 'GET')).toBe('growth.view');
    expect(keyForApiRequest('/api/super/growth/prospects/p1', 'PATCH')).toBe('growth.edit');
    expect(moduleForAppPath('/app/super/risks')).toBe('risks');
  });

  it('lets the box decide firm overview keys for any staff role (Z4)', () => {
    expect(holdsBox({ role: 'super_admin', access: [] }, 'growth.view')).toBe(true);
    expect(holdsBox({ role: 'admin', access: ['growth.view'] }, 'growth.view')).toBe(true);
    expect(holdsBox({ role: 'admin', access: [] }, 'growth.view')).toBe(false);
    expect(holdsBox({ role: 'manager', access: ['growth.view'] }, 'growth.view')).toBe(true);
    expect(holdsBox({ role: 'intern', access: [] }, 'growth.view')).toBe(false);
    // Keys not loaded: the default profile of the level decides.
    expect(holdsBox({ role: 'admin' }, 'growth.view')).toBe(false);
    expect(holdsBox({ role: 'manager' }, 'announcements.edit')).toBe(true);
    expect(holdsBox({ role: 'manager' }, 'growth.view')).toBe(false);
    expect(holdsBox({ role: 'client' }, 'growth.view')).toBe(false);
  });

  it('removes client profitability without its box', () => {
    const snap = { clients: { rows: [] } } as unknown as MisSnapshot;
    expect(stripMisSnapshot({ role: 'intern', access: [] }, snap).clients).toBeNull();
    expect(stripMisSnapshot({ role: 'intern', access: ['mis_profitability.view'] }, snap).clients).toEqual({ rows: [] });
    expect(FIELD_LOCKS.every((f) => isAccessKey(f.key))).toBe(true);
  });
});

describe('open boxes (Zoho profiles, Z4)', () => {
  it('keeps a box on any role when its module is open', () => {
    expect(normaliseKeys(['growth.view', 'announcements.edit', 'onboarding.edit'], 'intern')).toEqual(
      expect.arrayContaining(['growth.view', 'announcements.edit', 'announcements.view', 'onboarding.edit', 'onboarding.view']),
    );
    expect(normaliseKeys(['agent_results.view'], 'manager')).toContain('agent_results.view');
  });

  it('still drops a box of a capped module or a capped key below its level', () => {
    const lead = normaliseKeys(['people.view', 'access.view', 'clients.delete', 'approvals.view', 'watch.edit'], 'intern');
    expect(lead).toEqual([]);
    const manager = normaliseKeys(['firm_settings.edit', 'integrations.view', 'risks.view', 'people.delete'], 'manager');
    expect(manager).toEqual([]);
  });

  it('gives no role a box above its old level by default', () => {
    for (const level of ['intern', 'manager', 'admin'] as const) {
      for (const key of defaultKeysFor(level)) {
        const parsed = parseAccessKey(key)!;
        expect(levelAllows(level, parsed.module.actions[parsed.action]!), `${level} ${key}`).toBe(true);
      }
    }
  });
});
