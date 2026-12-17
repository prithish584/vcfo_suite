import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { BookDemoDialog } from './BookDemoDialog';
import { demoFetch, fillDemoDetails, json, postedBody } from './demo-test-helpers';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('BookDemoDialog', () => {
  it('asks the questions, then a time, posts once and shows the booked time with Close', async () => {
    const fetchMock = demoFetch(() => json({ ok: true, slotStart: '2026-12-21T05:30:00.000Z' }, 201));
    vi.stubGlobal('fetch', fetchMock);
    const onOpenChange = vi.fn();
    render(<BookDemoDialog open onOpenChange={onOpenChange} />);
    expect(screen.getByRole('dialog', { name: 'Book a demo' })).toBeInTheDocument();
    fillDemoDetails();
    fireEvent.click(screen.getByRole('button', { name: 'Next: pick a time' }));
    fireEvent.click(await screen.findByRole('radio', { name: '11:00 AM' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    await screen.findByText(/Your preferred time is Mon, 21 Dec 2026, 11:00 AM IST\. We have emailed asha@firm\.in and will confirm/);
    expect(fetchMock.mock.calls.filter((c) => c[0] === '/api/public/demo-request')).toHaveLength(1);
    expect(postedBody(fetchMock)).toMatchObject({ name: 'Asha Rao', phone: '+91 98765 43210', slot: '2026-12-21T05:30:00.000Z' });
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' }).find((b) => b.textContent === 'Close')!);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('shows the route error and keeps the answers', async () => {
    vi.stubGlobal('fetch', demoFetch(() => json({ error: 'Too many requests.' }, 429)));
    render(<BookDemoDialog open onOpenChange={() => {}} />);
    fillDemoDetails();
    fireEvent.click(screen.getByRole('button', { name: 'Next: pick a time' }));
    await screen.findByRole('radiogroup', { name: 'Time (IST)' });
    fireEvent.click(screen.getByRole('button', { name: 'Skip, just send' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many requests.');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByLabelText('Company')).toHaveValue('Northwind');
  });
});
