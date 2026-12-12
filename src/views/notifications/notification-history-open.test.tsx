import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppNotification } from '@/lib/checklist/checklist-notifications';
import { NOTIFICATION_SHOW_EVENT } from '@/lib/notifications/notification-popup';

/** A history row opens the one detail pop-up; "From" names the person, not only the company. */
const markNotificationRead = vi.fn();
const row: AppNotification = {
  id: 'h-1',
  kind: 'compliance.task',
  title: 'Sent back: GST return',
  body: 'Fix ITC',
  engagementId: 'e1',
  companyName: 'Acme',
  href: '/app/lead/compliances',
  createdAt: new Date().toISOString(),
  read: false,
  actorName: 'Priya',
};
vi.mock('next/navigation', () => ({ usePathname: () => '/app/manager/notifications' }));
vi.mock('@/context/AppContext', () => ({ useApp: () => ({ user: { id: 'u-1', role: 'manager' }, markNotificationRead }) }));
vi.mock('@/hooks/use-notification-history', () => ({ useNotificationHistory: () => ({ data: [row], isLoading: false, isError: false }) }));

const { default: NotificationHistoryPage } = await import('@/views/notifications/NotificationHistoryPage');

const shown: AppNotification[] = [];
const onShow = (e: Event) => shown.push((e as CustomEvent).detail.notification);
beforeEach(() => {
  shown.length = 0;
  markNotificationRead.mockClear();
  window.addEventListener(NOTIFICATION_SHOW_EVENT, onShow);
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
});
afterEach(() => window.removeEventListener(NOTIFICATION_SHOW_EVENT, onShow));

describe('notification history rows', () => {
  it('open the pop-up and are read; the row shows who did it', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NotificationHistoryPage />
      </QueryClientProvider>,
    );
    const title = await screen.findByText('Sent back: GST return');
    expect(screen.getAllByText(/Priya/).length).toBeGreaterThan(0);
    // No separate arrow or title link: the whole row is the one way in.
    expect(screen.queryByRole('link', { name: 'Sent back: GST return' })).toBeNull();
    fireEvent.click(title);
    expect(markNotificationRead).toHaveBeenCalledWith('h-1');
    expect(shown.map((n) => n.id)).toEqual(['h-1']);
  });
});
