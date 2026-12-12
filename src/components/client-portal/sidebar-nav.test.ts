import { describe, expect, it, vi } from 'vitest';

vi.mock('next-auth/react', () => ({ signOut: vi.fn() }));

const { portalNav, currentLeaf, isSameNavPage } = await import('./Sidebar');

/**
 * R-51 (D-29): the client sidebar keeps its order — Incorporation, Compliances, Registrations
 * while incorporating — with the shared icons: Landmark, CalendarCheck and BadgeCheck.
 * Owner, 11 Dec 2026: Incorporation and Compliances are plain items (no children) and the
 * Compliance calendar is its own item right after Compliances.
 */
describe('client portal sidebar (R-51)', () => {
  const nav = (after: boolean) => portalNav({ after, unread: 0, inc: '6/25', docs: 0 });

  it('while incorporating: Home, the practice block, then the work rows, then Updates', () => {
    const items = nav(false);
    expect(items.slice(0, 8).map((n) => n.t)).toEqual([
      'Home',
      'Incorporation',
      'Compliances',
      'Compliance calendar',
      'Registrations',
      'Labour registers',
      'Updates',
      'Requests',
    ]);
    expect(items.slice(1, 5).map((n) => n.i)).toEqual(['landmark', 'calendar-check', 'calendar-days', 'badge-check']);
    expect(items[1]).toMatchObject({ k: 'incorporation', badge: '6/25' });
    expect(items[1].kids).toBeUndefined();
    expect(items[2]).toMatchObject({ k: 'obligations', also: ['filings', 'budgets'] });
    expect(items[2].kids).toBeUndefined();
    expect(items[3].k).toBe('compliances');
    expect(items[3].kids).toBeUndefined();
    expect(items[4].k).toBe('registrations');

    // Labour registers is its own row, not a label inside Compliances.
    expect(items[5].k).toBe('labour-registers');
    expect(items[5].i).toBe('scroll-text');
    expect(items.map((n) => n.k)).not.toContain('payroll');
  });

  it('once incorporated: the order it had before R-51 is kept', () => {
    expect(nav(true).slice(1, 5).map((n) => n.t)).toEqual([
      'Compliances',
      'Compliance calendar',
      'Registrations',
      'Incorporation',
    ]);
  });
});

describe('Updates still opens into its children', () => {
  const updates = portalNav({ after: false, unread: 0, inc: '6/25', docs: 0 }).find((n) => n.g === 'updates')!;

  it('marks the child being read', () => {
    expect(updates.kids?.map((k) => k.t)).toEqual(['Announcements', 'Notifications']);
    expect(currentLeaf(updates.kids!, 'notifications', '/app/client/notifications')?.t).toBe('Notifications');
    expect(currentLeaf(updates.kids!, 'home', '/app/client')).toBeUndefined();
  });
});

describe('client portal sidebar: going back to a main page', () => {
  it('counts only the page itself as "already there", not a page under it', () => {
    expect(isSameNavPage('/app/client/registrations', '/app/client/registrations')).toBe(true);
    expect(isSameNavPage('/app/client/registrations/', '/app/client/registrations')).toBe(true);
    expect(isSameNavPage('/app/client/registrations/gst', '/app/client/registrations')).toBe(false);
    expect(isSameNavPage('/app/client/notifications', '/app/client/notifications?tab=all')).toBe(true);
  });
});
