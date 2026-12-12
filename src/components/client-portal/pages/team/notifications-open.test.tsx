import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppNotification } from '@/lib/checklist/checklist-notifications';
import { NOTIFICATION_SHOW_EVENT } from '@/lib/notifications/notification-popup';

/** A client notification row opens the same detail pop-up as the staff bell, with a client link. */
vi.mock('@/components/client-portal/PortalProvider', () => ({
  usePortal: () => ({ go: vi.fn(), toast: vi.fn(), shell: { team: [] } }),
  PORTAL_SHELL_KEY: ['client-portal', 'shell'],
}));

const row: AppNotification = {
  id: 'c-1',
  kind: 'checklist.deliver',
  title: 'Approve your Board Resolution',
  body: 'Your manager shared it',
  engagementId: 'e1',
  companyName: 'Acme',
  itemId: 'pre-2',
  href: '/app/manager/projects/acme/step/x',
  createdAt: new Date().toISOString(),
  read: false,
};

const { NotificationsPage } = await import('@/components/client-portal/pages/team/NotificationsPage');

const shown: AppNotification[] = [];
const onShow = (e: Event) => shown.push((e as CustomEvent).detail.notification);
const fetchMock = vi.fn(async (url: string, _init?: RequestInit) =>
  new Response(JSON.stringify(url.includes('/api/client/notifications') ? { notifications: [row] } : { profile: { whatsappOptIn: false, phoneE164: null } }), { status: 200 }),
);
beforeEach(() => {
  shown.length = 0;
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  window.addEventListener(NOTIFICATION_SHOW_EVENT, onShow);
});
afterEach(() => window.removeEventListener(NOTIFICATION_SHOW_EVENT, onShow));

describe('client notification rows', () => {
  it('open the pop-up with the client’s own link and are marked read', async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <NotificationsPage />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Approve your Board Resolution' }));
    expect(shown).toHaveLength(1);
    expect(shown[0]!.href).toBe('/app/client/board-resolution#notified');
    expect(shown[0]!.read).toBe(true);
    expect(fetchMock.mock.calls.some(([url, init]) => String(url) === '/api/client/notifications' && init?.method === 'POST')).toBe(true);
  });
});
