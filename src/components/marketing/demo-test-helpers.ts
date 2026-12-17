import { fireEvent, screen } from '@testing-library/react';
import { vi } from 'vitest';

/** Mon 21 Dec 2026, 11:00 and 11:30 AM IST. */
export const TEST_SLOTS = ['2026-12-21T05:30:00.000Z', '2026-12-21T06:00:00.000Z'];

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

/** A fetch that serves the free slots and answers the demo request with `send`. */
export function demoFetch(send: () => Response) {
  return vi.fn(async (url: string) => (url.startsWith('/api/public/demo-slots') ? json({ slots: TEST_SLOTS }) : send()));
}

export function fillDemoDetails() {
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Asha Rao' } });
  fireEvent.change(screen.getByLabelText('Work email'), { target: { value: 'asha@firm.in' } });
  fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '98765 43210' } });
  fireEvent.change(screen.getByLabelText('Company'), { target: { value: 'Northwind' } });
}

export function postedBody(fetchMock: ReturnType<typeof demoFetch>): unknown {
  const call = fetchMock.mock.calls.find((c) => c[0] === '/api/public/demo-request');
  return call ? JSON.parse((call as unknown as [string, RequestInit])[1].body as string) : undefined;
}
