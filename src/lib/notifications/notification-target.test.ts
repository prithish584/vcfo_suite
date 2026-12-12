import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { stepSlugForItemId } from '@/lib/slug';
import { notificationOpenHref } from '@/lib/notifications/notification-dismiss';
import {
  ROLE_PAGE_SECTIONS,
  notificationChecklistItemId,
  resolveNotificationHrefForRole,
} from '@/lib/notifications/notification-target';

/** A notification's link opens the reader's own page, never another role's (owner, 12 Dec 2026). */
describe('ROLE_PAGE_SECTIONS', () => {
  it('names only pages that exist under app/app/<segment>', () => {
    for (const [segment, sections] of Object.entries(ROLE_PAGE_SECTIONS)) {
      const dir = join(process.cwd(), 'app', 'app', segment);
      const missing = [...sections].filter((s) => !existsSync(join(dir, s)));
      expect({ segment, missing }).toEqual({ segment, missing: [] });
    }
  });

  it('lists every page folder of each role', () => {
    for (const [segment, sections] of Object.entries(ROLE_PAGE_SECTIONS)) {
      const dir = join(process.cwd(), 'app', 'app', segment);
      const folders = readdirSync(dir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && !d.name.startsWith('[') && !d.name.startsWith('(') && !d.name.startsWith('_'))
        .map((d) => d.name);
      const unlisted = folders.filter((f) => !sections.has(f));
      expect({ segment, unlisted }).toEqual({ segment, unlisted: [] });
    }
  });
});

describe('notificationChecklistItemId', () => {
  it('reads the itemId, else the step slug of the link', () => {
    expect(notificationChecklistItemId({ itemId: 'pre-1' })).toBe('pre-1');
    const slug = stepSlugForItemId('pre-5');
    expect(notificationChecklistItemId({ itemId: null, href: `/app/manager/projects/ember/step/${slug}#notified` })).toBe('pre-5');
    expect(notificationChecklistItemId({ itemId: 'task-uuid', href: '/app/lead/compliances' })).toBeNull();
  });
});

describe('resolveNotificationHrefForRole', () => {
  it('keeps links outside /app, links in the reader’s own pages, and every link for the super admin', () => {
    expect(resolveNotificationHrefForRole('/api/files/1', 'client', {})).toBe('/api/files/1');
    expect(resolveNotificationHrefForRole('/app/manager/approvals', 'manager', {})).toBe('/app/manager/approvals');
    expect(resolveNotificationHrefForRole('/app/manager/approvals', 'super_admin', {})).toBe('/app/manager/approvals');
  });

  it('opens a page the reader’s role also has in its own pages (window request sent to an admin)', () => {
    expect(resolveNotificationHrefForRole('/app/manager/approvals', 'admin', {})).toBe('/app/admin/approvals');
    expect(resolveNotificationHrefForRole('/app/admin/registrations?x=1', 'intern', {})).toBe('/app/lead/registrations?x=1');
  });

  it('opens the same step for the reader’s role', () => {
    const slug = stepSlugForItemId('pre-5');
    const leadLink = `/app/lead/engagements/ember/step/${slug}#notified`;
    expect(resolveNotificationHrefForRole(leadLink, 'manager', { engagementId: 'eng-1', itemId: 'pre-5' })).toMatch(
      /^\/app\/manager\/projects\/ember\/step\/[^#]+#notified$/,
    );
    expect(resolveNotificationHrefForRole(leadLink, 'client', { itemId: 'pre-5' })).toMatch(/^\/app\/client\/incorporation\/step\/[^#]+#notified$/);
  });

  it('opens the board resolution page for its steps', () => {
    expect(resolveNotificationHrefForRole('/app/manager/projects/ember/step/x', 'client', { itemId: 'pre-2' })).toBe(
      '/app/client/board-resolution#notified',
    );
  });

  it('opens the reader’s record of the client, else the reader’s home', () => {
    expect(resolveNotificationHrefForRole('/app/admin/projects/ember', 'intern', { engagementId: 'eng-1' })).toMatch(/^\/app\/lead\/engagements\/ember/);
    expect(resolveNotificationHrefForRole('/app/admin/firm-settings', 'client', {})).toBe('/app/client/incorporation');
    expect(resolveNotificationHrefForRole('/app/admin/firm-settings', 'intern', {})).toBe('/app/lead/today');
  });

  it('moves old /app/intern links to /app/lead', () => {
    expect(resolveNotificationHrefForRole('/app/intern/today', 'intern', {})).toBe('/app/lead/today');
  });

  it('is what notificationOpenHref returns', () => {
    expect(notificationOpenHref({ href: '/app/manager/approvals' }, 'admin')).toBe('/app/admin/approvals');
  });
});
