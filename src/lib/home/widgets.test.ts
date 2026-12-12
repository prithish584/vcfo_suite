import { describe, expect, it } from 'vitest';
import { DEFAULT_HOME_LAYOUTS, HOME_WIDGETS, availableHomeWidgets, homeWidgetsFor } from './widgets';
import { ACCESS_MODULES } from '@/lib/access/catalog';

const ids = (list: Array<{ id: string }>) => list.map((w) => w.id);

describe('one Home (ONE-APP.md, P5)', () => {
  it('every card names a real access module', () => {
    const modules = new Set(ACCESS_MODULES.map((m) => m.id));
    for (const w of HOME_WIDGETS) if (w.module) expect(modules.has(w.module)).toBe(true);
  });

  it('every default layout names only real cards, once each', () => {
    const known = new Set(ids([...HOME_WIDGETS]));
    for (const layout of Object.values(DEFAULT_HOME_LAYOUTS)) {
      for (const id of layout) expect(known.has(id)).toBe(true);
      expect(new Set(layout).size).toBe(layout.length);
    }
  });

  it('the super admin sees the whole default layout', () => {
    expect(ids(homeWidgetsFor({ role: 'super_admin', access: [] }))).toEqual([...DEFAULT_HOME_LAYOUTS.super_admin]);
  });

  it('a card shows only when its module is open', () => {
    const lead = { role: 'intern', access: ['clients.view'] };
    expect(ids(homeWidgetsFor(lead))).toEqual(['my_day', 'clients']);
    const admin = { role: 'admin', access: ['clients.view', 'compliances.view'] };
    // Firm practice and Escalations need the Firm health box, which no admin has on day one.
    expect(ids(homeWidgetsFor(admin))).toEqual(['my_day', 'clients', 'compliance_month']);
    expect(ids(homeWidgetsFor({ ...admin, access: [...admin.access, 'firm_health.view'] }))).toContain('firm_pulse');
  });

  it('a personal layout wins, but still cannot show a closed card', () => {
    const manager = { role: 'manager', access: ['clients.view', 'board_meetings.view'] };
    expect(ids(homeWidgetsFor(manager, ['board_meetings', 'my_day', 'top_risks', 'nope', 'my_day']))).toEqual(['board_meetings', 'my_day']);
  });

  it('clients, developers and nobody get no staff board', () => {
    expect(homeWidgetsFor({ role: 'client', access: null })).toEqual([]);
    expect(homeWidgetsFor({ role: 'developer', access: null })).toEqual([]);
    expect(homeWidgetsFor(null)).toEqual([]);
    expect(availableHomeWidgets({ role: 'client', access: null })).toEqual([]);
  });
});
