import { describe, expect, it } from 'vitest';
import { BadgeCheck, CalendarCheck, Landmark } from 'lucide-react';
import { SERVICE_LINES } from '@/lib/compliance/service-lines';
import type { Role } from '@/lib/auth';
import {
  PRACTICE_BLOCK_LABELS,
  developerItems,
  filterNavByAccess,
  staffMenuFor,
  STAFF_MENU_ORDER,
  isNavGroup,
  isNavSectionBreak,
  sidebarItemsFor,
  withAssistRuns,
  type NavEntry,
} from './sidebar-items';

/**
 * R-51 (D-29), as changed by the owner taste pass (4 Dec 2026) and the CEO's service lines
 * (Dec 2026): staff get a short practice block, Compliances (a group with one leaf per service line),
 * Compliance calendar and Registrations (Incorporation lives inside each client record). The client keeps the full block: Incorporation, Compliances (group), Registrations.
 * The block sits after the role's own daily rows and before Labour registers. The developer has no block.
 */

function label(e: NavEntry): string {
  return isNavSectionBreak(e) ? `--${e.id}` : e.label;
}

function hrefs(e: NavEntry): string[] {
  if (isNavSectionBreak(e)) return [];
  return isNavGroup(e) ? e.items.map((leaf) => leaf.to) : [e.to];
}

/** Staff block: the row before, the three entries, and the row after. */
function staffBlock(role: Role, staffBase: string) {
  const items = sidebarItemsFor(role, staffBase);
  const at = items.findIndex((e) => label(e) === 'Compliances');
  expect(at).toBeGreaterThan(0);
  return { before: label(items[at - 1]), three: items.slice(at, at + 3), after: label(items[at + 3]), items };
}

function expectStaffShape(three: NavEntry[]) {
  expect(three.map(label)).toEqual([...PRACTICE_BLOCK_LABELS]);
  const [group, cal, reg] = three;
  expect(isNavGroup(group) ? group.items.map((l) => l.label) : null).toEqual(SERVICE_LINES.map((l) => l.label));
  expect(isNavSectionBreak(cal) ? null : cal.icon).toBe(CalendarCheck);
  expect(isNavSectionBreak(reg) ? null : reg.icon).toBe(BadgeCheck);
}

/** The service-line leaves under one compliances root, in menu order. */
function lineHrefs(root: string): string[] {
  return SERVICE_LINES.map((l) => `${root}/compliances/obligations?line=${l.id}`);
}

const STAFF: Array<{ role: Role; base: string; before: string }> = [
  { role: 'intern', base: '/app/lead', before: 'Clients' },
  { role: 'manager', base: '/app/manager', before: 'People' },
  // Managers is a tab of People now, so People sits right before the block.
  { role: 'admin', base: '/app/admin', before: 'People' },
];

describe('practice block (R-51)', () => {
  for (const { role, base, before } of STAFF) {
    it(`${role}: Compliances (service lines), Compliance calendar, Registrations after ${before}, before Labour registers`, () => {
      const b = staffBlock(role, base);
      expect(b.before).toBe(before);
      expect(b.after).toBe('Labour registers');
      expectStaffShape(b.three);
      expect(b.three.flatMap(hrefs)).toEqual([...lineHrefs(base), `${base}/compliances/calendar`, `${base}/registrations`]);
      // Incorporation and the old Registrations group are no longer in the staff sidebar.
      expect(b.items.map(label)).not.toContain('Incorporation');
      expect(b.items.filter((e) => label(e) === 'Compliances')).toHaveLength(1);
      expect(b.items.filter((e) => label(e) === 'Registrations')).toHaveLength(1);
    });
  }

  it('lead: the Compliance calendar is always there, whatever the clients', () => {
    expect(sidebarItemsFor('intern', '/app/lead').map(label)).toContain('Compliance calendar');
  });

  it('super admin: the block replaces Practice areas, before Labour registers', () => {
    const b = staffBlock('super_admin', '/app/super');
    // One menu (ONE-APP.md, P4): the super admin's People row now sits with everyone else's.
    expect(b.before).toBe('People');
    expect(b.after).toBe('Labour registers');
    expectStaffShape(b.three);
    expect(b.items.map(label)).not.toContain('Practice areas');
    // The super admin jumps to the firm's compliances and calendar and its own Practice registrations page.
    expect(b.three.flatMap(hrefs)).toEqual([
      ...lineHrefs('/app/admin'),
      '/app/admin/compliances/calendar',
      '/app/super/practice/registrations',
    ]);
  });

  it('client (staff-shell fallback): the full block after Home', () => {
    const items = sidebarItemsFor('client', '/app/client');
    const at = items.findIndex((e) => label(e) === 'Incorporation');
    expect(at).toBeGreaterThan(0);
    const three = items.slice(at, at + 3);
    expect(label(items[at - 1])).toBe('Home');
    expect(label(items[at + 3])).toBe('Labour registers');
    expect(three.map(label)).toEqual(['Incorporation', 'Compliances', 'Registrations']);
    expect(isNavSectionBreak(three[0]) ? null : three[0].icon).toBe(Landmark);
    expect(isNavGroup(three[1]) ? three[1].icon : null).toBe(CalendarCheck);
    expect(isNavSectionBreak(three[2]) ? null : three[2].icon).toBe(BadgeCheck);
    expect(three.flatMap(hrefs)).toEqual([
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

describe('taste sweep: one item per topic (P02, P03, P04, P06)', () => {
  const STAFF_ROLES: Array<[Role, string]> = [
    ['super_admin', '/app/super'],
    ['admin', '/app/admin'],
    ['manager', '/app/manager'],
    ['intern', '/app/lead'],
  ];
  const labels = (role: Role, base: string) => sidebarItemsFor(role, base).map(label);

  it.each(STAFF_ROLES)('%s: no Updates group, no Announcements/Notifications/Official rows, no Docs group', (role, base) => {
    const items = sidebarItemsFor(role, base);
    for (const name of ['Updates', 'Announcements', 'Notifications', 'Official updates', 'Docs']) expect(items.map(label)).not.toContain(name);
    // The one group staff keep is Compliances, which holds the service lines (CEO request, Dec 2026).
    expect(items.filter((e) => isNavGroup(e)).map(label)).toEqual(['Compliances']);
  });

  it.each([
    ['admin', '/app/admin'],
    ['manager', '/app/manager'],
    ['intern', '/app/lead'],
    ['super_admin', '/app/super'],
  ] as Array<[Role, string]>)('%s: one Documents item that opens the Vault', (role, base) => {
    const docs = sidebarItemsFor(role, base).filter((e) => label(e) === 'Documents');
    expect(docs).toHaveLength(1);
    expect(hrefs(docs[0]!)).toEqual([`${base}/vault`]);
  });

  it('manager: no Project leads row (a tab of People)', () => {
    expect(labels('manager', '/app/manager')).not.toContain('Project leads');
    expect(hrefs(sidebarItemsFor('manager', '/app/manager').find((e) => label(e) === 'People')!)).toEqual(['/app/manager/people']);
  });

  it('super admin: one Audit item, no Firm log or Client log', () => {
    const names = labels('super_admin', '/app/super');
    expect(names).not.toContain('Firm log');
    expect(names).not.toContain('Client log');
    expect(names.filter((n) => n === 'Audit')).toHaveLength(1);
  });
});

describe('withAssistRuns', () => {
  const hrefs = (items: NavEntry[]) => items.flatMap((e) => (isNavSectionBreak(e) || isNavGroup(e) ? [] : [e.to]));

  it.each([
    ['super_admin', '/app/super'],
    ['admin', '/app/admin'],
    ['manager', '/app/manager'],
  ] as const)('%s gets the Agents group (VCFO and eight leads) right after the tools break', (role, base) => {
    const items = withAssistRuns(sidebarItemsFor(role, '/app/manager'), role, '/app/manager');
    const at = items.findIndex((e) => isNavSectionBreak(e));
    const next = items[at + 1]!;
    expect(isNavGroup(next) && next.label).toBe('Agents');
    expect(isNavGroup(next) && next.items.map((leaf) => leaf.label)).toEqual(['VCFO', 'Onboarding', 'Incorporation', 'Registrations', 'GST', 'MCA · ROC · FEMA', 'Labour', 'Tax · TDS', 'Notices']);
    expect(isNavGroup(next) && next.items[1]!.to).toBe(`${base}/agents?lead=onboarding`);
    expect(hrefs(items).some((h) => h.endsWith('/assist-runs') || h.endsWith('/agent-results'))).toBe(false);
  });

  it('the project lead keeps Agent runs right after the tools break', () => {
    const items = withAssistRuns(sidebarItemsFor('intern', '/app/manager'), 'intern', '/app/manager');
    const at = items.findIndex((e) => isNavSectionBreak(e));
    const next = items[at + 1]!;
    expect(!isNavSectionBreak(next) && !isNavGroup(next) && next.to).toBe('/app/lead/assist-runs');
    expect(!isNavSectionBreak(next) && !isNavGroup(next) && next.label).toBe('Agent runs');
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

describe('one menu (ONE-APP.md, P4)', () => {
  const STAFF_ROLES: Array<[Role, string]> = [
    ['super_admin', '/app/super'],
    ['admin', '/app/admin'],
    ['manager', '/app/manager'],
    ['intern', '/app/lead'],
  ];
  const rows = (role: Role) => staffMenuFor(role).filter((e) => !isNavSectionBreak(e)).map(label);
  const OWNER_ONLY = ['Firm', 'Portal', 'Developer console'];

  it('every staff role gets its rows in the one shared order, with the same names', () => {
    const master = [...STAFF_MENU_ORDER];
    for (const [role] of STAFF_ROLES) {
      const mine = rows(role).filter((n) => !OWNER_ONLY.includes(n));
      const order = mine.map((n) => master.indexOf(n));
      expect(order.every((i) => i >= 0)).toBe(true);
      expect([...order].sort((a, b) => a - b)).toEqual(order);
    }
  });

  it.each(STAFF_ROLES)('%s: the rows link inside the person\'s own workspace', (role, base) => {
    for (const e of staffMenuFor(role)) {
      if (isNavSectionBreak(e) || isNavGroup(e)) continue;
      if (role === 'super_admin') continue;
      expect(e.to.startsWith(`${base}/`)).toBe(true);
    }
  });

  it('the same names for the same page in every workspace', () => {
    expect(rows('manager')).toContain('Clients');
    expect(rows('admin')).toContain('Clients');
    expect(rows('intern')).toContain('Clients');
    expect(rows('super_admin')[0]).toBe('Today');
    for (const [role] of STAFF_ROLES) expect(rows(role)).not.toContain('Projects');
  });

  it('only the super admin gets the owner rows', () => {
    for (const name of OWNER_ONLY) expect(rows('super_admin')).toContain(name);
    for (const role of ['admin', 'manager', 'intern'] as const) for (const name of OWNER_ONLY) expect(rows(role)).not.toContain(name);
  });

  it('a row whose page is not in the workspace is left out', () => {
    expect(rows('intern')).not.toContain('Firm settings');
    expect(rows('manager')).not.toContain('Ask VCFO sources');
    expect(rows('intern')).not.toContain('Risks');
  });

  it('the Team row follows the Firm health box, so day one is unchanged for admins and managers', () => {
    const none = (key: string) => key !== 'firm_health';
    for (const role of ['admin', 'manager'] as const) {
      const shown = filterNavByAccess(staffMenuFor(role), none).map(label);
      expect(shown).not.toContain('Team');
      const withBox = filterNavByAccess(staffMenuFor(role), () => true).map(label);
      expect(withBox).toContain('Team');
    }
  });
});
