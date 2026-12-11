import { describe, expect, it } from 'vitest';
import { panelTabItems } from './bell-panel-tabs';

const base = { isDeveloper: false, officialOn: false, notificationsUnread: 0, announcementsUnread: 0 };

describe('panelTabItems (P02)', () => {
  it('has Notifications and Announcements, with unread counts only when above zero', () => {
    expect(panelTabItems({ ...base, notificationsUnread: 13 })).toEqual([
      { key: 'notifications', label: 'Notifications', count: 13 },
      { key: 'announcements', label: 'Announcements', count: undefined },
    ]);
  });

  it('adds Official only while Watch is on', () => {
    expect(panelTabItems({ ...base, officialOn: true }).map((t) => t.label)).toEqual(['Notifications', 'Announcements', 'Official']);
  });

  it('gives the developer Announcements alone', () => {
    expect(panelTabItems({ ...base, isDeveloper: true, officialOn: true }).map((t) => t.label)).toEqual(['Announcements']);
  });
});
