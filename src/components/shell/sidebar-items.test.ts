import { describe, expect, it } from 'vitest';
import { BadgeCheck, CalendarCheck, Landmark } from 'lucide-react';
import type { Role } from '@/lib/auth';
import {
  PRACTICE_BLOCK_LABELS,
  developerItems,
  isNavGroup,
  isNavSectionBreak,
  sidebarItemsFor,
  withAssistRuns,
  withOfficialUpdates,
  type NavEntry,
} from './sidebar-items';

/**
 * R-51 (D-29): every practice role has the same practice block, in the client's order —
 * Incorporation (Landmark), Compliances (CalendarCheck group), Registrations (BadgeCheck) —
 * right after the role's own daily rows and before Updates. The developer has no block.
 */

function label(e: NavEntry): string {
  return isNavSectionBreak(e) ? `--${e.id}` : e.label;
}

function hrefs(e: NavEntry): string[] {
  if (isNavSectionBreak(e)) return [];
  return isNavGroup(e) ? e.items.map((leaf) => leaf.to) : [e.to];
}

/** The block, plus the row before it and the row after it. */
function block(role: Role, staffBase: string) {
  const items = sidebarItemsFor(role, staffBase);
  const at = items.findIndex((e) => label(e) === 'Incorporation');
  expect(at).toBeGreaterThan(0);
  return { before: label(items[at - 1]), three: items.slice(at, at + 3), after: label(items[at + 3]), items };
}

function expectBlockShape(three: NavEntry[]) {
  expect(three.map(label)).toEqual([...PRACTICE_BLOCK_LABELS]);
  const [inc, comp, reg] = three;
  // NV-01: staff Incorporation is a dropdown (the client keeps a plain link).
  expect(isNavSectionBreak(inc) ? null : inc.icon).toBe(Landmark);
  expect(isNavGroup(comp) ? comp.icon : null).toBe(CalendarCheck);
  // Registrations is a group for staff (with the GST and DIN lookups) and a flat item for the client.
  expect(isNavSectionBreak(reg) ? null : reg.icon).toBe(BadgeCheck);
}

const STAFF: Array<{ role: Role; base: string; before: string }> = [
  { role: 'intern', base: '/app/lead', before: 'Clients' },
  { role: 'manager', base: '/app/manager', before: 'Project leads' },
  { role: 'admin', base: '/app/admin', before: 'Managers' },
];

describe('practice block (R-51)', () => {
  for (const { role, base, before } of STAFF) {
    it(`${role}: Incorporation, Compliances, Registrations after ${before}, before Labour registers`, () => {
      const b = block(role, base);
      expect(b.before).toBe(before);
      expect(b.after).toBe('Labour registers');
      expectBlockShape(b.three);
      expect(b.three.flatMap(hrefs)).toEqual([
        `${base}/incorporation`,
        `${base}/incorporation?view=part-a`,
        `${base}/incorporation?view=part-b`,
        `${base}/incorporation?view=board-resolutions`,
        `${base}/incorporation?view=documents`,
        `${base}/compliances/obligations`,
        `${base}/compliances/calendar`,
        `${base}/compliances/filings`,
        `${base}/registrations`,
        `${base}/tools/gst-lookup`,
        `${base}/tools/lookup`,
      ]);
      expect(isNavGroup(b.three[1]) ? b.three[1].items.map((l) => l.label) : []).toEqual(['Obligations', 'Calendar', 'Filings']);
      expect(isNavGroup(b.three[2]) ? b.three[2].items.map((l) => l.label) : []).toEqual(['Overview', 'GST Lookup', 'MCA Lookup']);
      // Each entry appears once: the old Registrations row after Compliances is gone.
      expect(b.items.filter((e) => label(e) === 'Registrations')).toHaveLength(1);
    });
  }

  it('lead: Compliances is always there, whatever the clients', () => {
    expect(sidebarItemsFor('intern', '/app/lead').map(label)).toContain('Compliances');
  });

  it('super admin: the block replaces Practice areas, after Clients, on the Practice routes', () => {
    const b = block('super_admin', '/app/super');
    expect(b.before).toBe('Clients');
    expect(b.after).toBe('Labour registers');
    expectBlockShape(b.three);
    expect(b.items.map(label)).not.toContain('Practice areas');
    expect(b.three.flatMap(hrefs)).toEqual([
      '/app/super/practice/incorporation',
      '/app/super/practice/incorporation?view=part-a',
      '/app/super/practice/incorporation?view=part-b',
      '/app/super/practice/incorporation?view=board-resolutions',
      '/app/super/practice/incorporation?view=documents',
      '/app/super/practice/compliances',
      '/app/super/practice/filings',
      '/app/super/practice/registrations',
      '/app/admin/tools/gst-lookup',
      '/app/admin/tools/lookup',
    ]);
    expect(isNavGroup(b.three[1]) ? b.three[1].items.map((l) => l.label) : []).toEqual(['Obligations', 'Filings']);
  });

  it('client (staff-shell fallback): the same block after Home', () => {
    const b = block('client', '/app/client');
    expect(b.before).toBe('Home');
    expect(b.after).toBe('Labour registers');
    expectBlockShape(b.three);
    expect(b.three.flatMap(hrefs)).toEqual([
      '/app/client/incorporation',
      '/app/client/compliances/obligations',
      '/app/client/compliances/calendar',
      '/app/client/compliances/filings',
      '/app/client/registrations',
    ]);
  });

  it('developer: unchanged, no practice block', () => {
    const items = sidebarItemsFor('developer', '/app/admin');
    expect(items).toBe(developerItems);
    for (const name of PRACTICE_BLOCK_LABELS) expect(items.map(label)).not.toContain(name);
  });

  it('super admin inside the developer console sees the console items', () => {
    expect(sidebarItemsFor('super_admin', '/app/super', true)).toBe(developerItems);
  });
});

describe('withOfficialUpdates', () => {
  it('adds the leaf to the Updates group only, on the role base', () => {
    const items = withOfficialUpdates(sidebarItemsFor('intern', '/app/lead'));
    const updates = items.find((entry) => isNavGroup(entry) && entry.label === 'Updates');
    expect(isNavGroup(updates!) && updates.items.map((leaf) => leaf.to)).toContain('/app/lead/watch');
    expect(sidebarItemsFor('intern', '/app/lead').flatMap((entry) => (isNavGroup(entry) ? entry.items : [])).some((leaf) => leaf.to.endsWith('/watch'))).toBe(false);
  });
});

describe('withAssistRuns', () => {
  const hrefs = (items: NavEntry[]) => items.flatMap((e) => (isNavSectionBreak(e) || isNavGroup(e) ? [] : [e.to]));

  it.each([
    ['super_admin', '/app/super/assist-runs'],
    ['admin', '/app/admin/assist-runs'],
    ['manager', '/app/manager/assist-runs'],
    ['intern', '/app/lead/assist-runs'],
  ] as const)('%s gets Agent runs right after the tools break', (role, href) => {
    const items = withAssistRuns(sidebarItemsFor(role, '/app/manager'), role, '/app/manager');
    const at = items.findIndex((e) => isNavSectionBreak(e));
    const next = items[at + 1]!;
    expect(!isNavSectionBreak(next) && !isNavGroup(next) && next.to).toBe(href);
    expect(!isNavSectionBreak(next) && !isNavGroup(next) && next.label).toBe('Agent runs');
  });

  it.each([
    ['super_admin', '/app/super/agent-results', true],
    ['admin', '/app/admin/agent-results', true],
    ['manager', '/app/manager/agent-results', false],
    ['intern', '/app/lead/agent-results', false],
  ] as const)('%s gets Agent results: %s is %s', (role, href, has) => {
    expect(hrefs(withAssistRuns(sidebarItemsFor(role, '/app/manager'), role, '/app/manager')).includes(href)).toBe(has);
  });

  it.each(['client', 'developer', 'partner'] as const)('%s never gets it', (role: Role) => {
    expect(hrefs(withAssistRuns(sidebarItemsFor(role, '/app/manager'), role, '/app/manager')).some((h) => h.endsWith('/assist-runs'))).toBe(false);
  });

  it('stays out of the developer console', () => {
    const items = sidebarItemsFor('super_admin', '/app/super', true);
    expect(withAssistRuns(items, 'super_admin', '/app/super', true)).toBe(items);
  });
});

describe('MIS row', () => {
  it.each([
    ['admin', '/app/admin', '/app/admin/mis'],
    ['manager', '/app/manager', '/app/manager/mis'],
    ['intern', '/app/lead', '/app/lead/mis'],
    ['super_admin', '/app/super', '/app/super/practice/mis'],
  ] as Array<[Role, string, string]>)('%s has MIS right after Budgets', (role, base, href) => {
    const items = sidebarItemsFor(role, base).filter((e) => !isNavSectionBreak(e) && !isNavGroup(e)) as Array<{ label: string; to: string }>;
    const at = items.findIndex((e) => e.label === 'Budgets');
    expect(items[at + 1]).toMatchObject({ label: 'MIS', to: href });
  });

  it('a client has no MIS row', () => {
    expect(sidebarItemsFor('client', '/app/client').some((e) => !isNavSectionBreak(e) && e.label === 'MIS')).toBe(false);
  });
});
