import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppNotification } from '@/lib/checklist/checklist-notifications';
import { getItem } from '@/data/checklist';

/**
 * Clicking a notification opens one pop-up with the exact detail (owner, 12 Dec 2026): the
 * genie card shows the title, the key–value rows and one primary action, and marks the row read.
 */
const markNotificationRead = vi.fn();
let role = 'manager';
vi.mock('@/context/AppContext', () => ({
  useApp: () => ({ user: { id: 'u-1', role }, markNotificationRead }),
}));
vi.mock('@/hooks/use-shell-appearance', () => ({ useShellAppearance: () => ({ reduceMotion: true }) }));

const { NotificationLivePopup } = await import('@/components/notifications/NotificationLivePopup');
const { requestNotificationPopup } = await import('@/lib/notifications/notification-popup');

function row(over: Partial<AppNotification>): AppNotification {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    kind: 'review.requested' as AppNotification['kind'],
    title: 'Ready for review: Name approval',
    body: 'Please review',
    engagementId: 'eng-1',
    companyName: 'Ember Foods',
    itemId: 'pre-5',
    href: '/app/lead/engagements/ember/step/x#notified',
    createdAt: '2026-12-12T05:30:00.000Z',
    read: false,
    actorName: 'Priya',
    ...over,
  };
}

function mount(theme?: 'light' | 'dark') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ notifications: [] }), { status: 200 })));
  return render(
    <QueryClientProvider client={client}>
      <NotificationLivePopup theme={theme} />
    </QueryClientProvider>,
  );
}

/*
 * Each test opens a row with its own id. The pop-up queue lives in the module, so the whole file
 * shares it, and a parked card shifts that queue a moment later when the front row still has its
 * id. With one id for every test, a slow run let the first test's late shift empty the next
 * test's queue and close its card before the checks.
 */
beforeEach(() => {
  markNotificationRead.mockClear();
  role = 'manager';
  window.localStorage.clear();
});

describe('notification detail pop-up', () => {
  it('shows who, client, phase, step and status, and opens the step for the reader’s role', async () => {
    mount();
    await act(async () => {
      requestNotificationPopup(row({ detail: { from: 'In progress', to: 'Submitted for review' } }));
    });
    const detail = await screen.findByText('Ember Foods');
    const list = detail.closest('[data-notification-detail]') as HTMLElement;
    expect(within(list).getByText('Priya')).toBeInTheDocument();
    expect(within(list).getByText(getItem('pre-5')!.title)).toBeInTheDocument();
    expect(within(list).getByText('In progress → Submitted for review')).toBeInTheDocument();
    const open = screen.getByRole('link', { name: 'Open step' });
    // A lead's link opens the manager's own step page.
    expect(open.getAttribute('href')).toMatch(/^\/app\/manager\/projects\/ember\/step\//);
    const stay = (e: Event) => e.preventDefault();
    document.addEventListener('click', stay);
    fireEvent.click(open);
    document.removeEventListener('click', stay);
    expect(markNotificationRead).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111');
    expect(screen.queryByRole('link', { name: /Open page/ })).toBeNull();
  });

  it('shows a sent email’s recipients, subject and status', async () => {
    mount();
    await act(async () => {
      requestNotificationPopup(row({ id: '22222222-2222-4222-8222-222222222222', kind: 'email.skipped', title: 'Your name is approved', body: 'Not sent to a@x.in — email is off.', recipients: ['a@x.in', 'b@x.in'] }));
    });
    const to = await screen.findByText('a@x.in, b@x.in');
    const list = to.closest('[data-notification-detail]') as HTMLElement;
    expect(within(list).getByText('Skipped')).toBeInTheDocument();
    expect(within(list).getByText('email is off')).toBeInTheDocument();
    expect(within(list).getAllByText('Your name is approved').length).toBeGreaterThan(0);
  });

  it('offers Download for a file link and themes the client portal card', async () => {
    role = 'client';
    const { baseElement } = mount('dark');
    await act(async () => {
      requestNotificationPopup(row({ id: '33333333-3333-4333-8333-333333333333', kind: 'compliance.task' as AppNotification['kind'], itemId: 't-1', href: '/api/files/abc', detail: undefined }));
    });
    const download = await screen.findByRole('link', { name: 'Download' });
    expect(download).toHaveAttribute('href', '/api/files/abc');
    expect(baseElement.querySelector('[data-theme="dark"]')).not.toBeNull();
  });
});
