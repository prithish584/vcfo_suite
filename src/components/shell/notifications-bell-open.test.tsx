import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppNotification } from '@/lib/checklist/checklist-notifications';
import { NOTIFICATION_SHOW_EVENT } from '@/lib/notifications/notification-popup';

/** Every bell row, received or sent, opens the one detail pop-up and is marked read. */
const markNotificationRead = vi.fn();
const rows: AppNotification[] = [
  {
    id: 'r-1',
    kind: 'compliance.task',
    title: 'Sent back: GST return',
    body: 'Fix ITC',
    engagementId: 'e1',
    companyName: 'Acme',
    href: '/app/lead/compliances',
    createdAt: '2026-12-12T05:00:00.000Z',
    read: false,
  },
  {
    id: 's-1',
    kind: 'email.failed',
    title: 'Your name is approved',
    body: 'Failed for a@x.in — bounced',
    engagementId: 'e1',
    companyName: 'Acme',
    href: '#',
    createdAt: '2026-12-12T04:00:00.000Z',
    read: false,
  },
];
vi.mock('@/context/AppContext', () => ({
  useApp: () => ({
    user: { id: 'u-1', role: 'manager' },
    notifications: rows,
    unreadNotificationCount: 2,
    markNotificationRead,
    markAllNotificationsRead: vi.fn(),
    dismissNotifications: vi.fn(),
    restoreNotifications: vi.fn(),
  }),
}));
vi.mock('@/components/shell/use-announcement-feed', () => ({ useAnnouncementFeed: () => ({ unread: 0, items: [] }) }));
vi.mock('@/hooks/use-watch', () => ({ useWatchEnabled: () => false }));
vi.mock('@/components/shell/AnnouncementsPanel', () => ({ AnnouncementsPanel: () => null }));
vi.mock('@/components/shell/OfficialPanel', () => ({ OfficialPanel: () => null }));

const { NotificationsBell } = await import('@/components/shell/NotificationsBell');

const shown: AppNotification[] = [];
const onShow = (e: Event) => shown.push((e as CustomEvent).detail.notification);
beforeEach(() => {
  markNotificationRead.mockClear();
  shown.length = 0;
  window.addEventListener(NOTIFICATION_SHOW_EVENT, onShow);
});
afterEach(() => window.removeEventListener(NOTIFICATION_SHOW_EVENT, onShow));

describe('bell rows', () => {
  it('opens the pop-up for a received row', async () => {
    render(<NotificationsBell />);
    fireEvent.click(screen.getByRole('button', { name: /notifications/i }));
    fireEvent.click(await screen.findByText('Sent back: GST return'));
    expect(markNotificationRead).toHaveBeenCalledWith('r-1');
    expect(shown.map((n) => n.id)).toContain('r-1');
  });

  it('opens the pop-up for a sent row too', async () => {
    render(<NotificationsBell />);
    fireEvent.click(screen.getByRole('button', { name: /notifications/i }));
    fireEvent.click(await screen.findByRole('tab', { name: /Sent/ }));
    fireEvent.click(await screen.findByText('Your name is approved'));
    expect(markNotificationRead).toHaveBeenCalledWith('s-1');
    expect(shown.map((n) => n.id)).toContain('s-1');
  });
});
