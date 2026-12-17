import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ContactForm } from './ContactForm';
import { demoFetch, fillDemoDetails, json, postedBody } from './demo-test-helpers';

afterEach(() => {
  vi.unstubAllGlobals();
});

async function toTimeStep() {
  fillDemoDetails();
  fireEvent.click(screen.getByRole('button', { name: 'Next: pick a time' }));
  await screen.findByRole('radiogroup', { name: 'Time (IST)' });
}

describe('ContactForm (Book a demo)', () => {
  it('asks the five questions, phone with country code', () => {
    render(<ContactForm />);
    for (const label of ['Name', 'Work email', 'Phone', 'Company']) expect(screen.getByLabelText(label)).toBeRequired();
    expect(screen.getByLabelText(/Message/)).not.toBeRequired();
    expect(screen.getByLabelText('Country code')).toHaveValue('+91');
  });

  it('books the picked time in the same request and confirms it', async () => {
    const fetchMock = demoFetch(() => json({ ok: true, slotStart: '2026-12-21T06:00:00.000Z' }, 201));
    vi.stubGlobal('fetch', fetchMock);
    render(<ContactForm />);
    await toTimeStep();
    expect(screen.getByRole('button', { name: 'Send request' })).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: '11:30 AM' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    await screen.findByText('Thank you for requesting a demo.');
    expect(screen.getByText(/Your preferred time is Mon, 21 Dec 2026, 11:30 AM IST\. We have emailed asha@firm\.in and will confirm/)).toBeInTheDocument();
    expect(postedBody(fetchMock)).toEqual({
      name: 'Asha Rao',
      email: 'asha@firm.in',
      company: 'Northwind',
      phone: '+91 98765 43210',
      slot: '2026-12-21T06:00:00.000Z',
      website: '',
    });
  });

  it('sends without a time on Skip', async () => {
    const fetchMock = demoFetch(() => json({ ok: true, slotStart: null }, 201));
    vi.stubGlobal('fetch', fetchMock);
    render(<ContactForm />);
    await toTimeStep();
    fireEvent.click(screen.getByRole('radio', { name: '11:00 AM' }));
    fireEvent.click(screen.getByRole('button', { name: 'Skip, just send' }));
    await screen.findByText(/will be in touch to fix a time/);
    expect(postedBody(fetchMock)).not.toHaveProperty('slot');
  });

  it('clears the pick and reloads the times when the slot was just taken', async () => {
    const fetchMock = demoFetch(() => json({ error: 'That time was just booked. Pick another.', code: 'slot_taken' }, 409));
    vi.stubGlobal('fetch', fetchMock);
    render(<ContactForm />);
    await toTimeStep();
    fireEvent.click(screen.getByRole('radio', { name: '11:30 AM' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That time was just booked. Pick another.');
    expect(screen.getByRole('button', { name: 'Send request' })).toBeDisabled();
    expect(fetchMock.mock.calls.filter((c) => c[0] === '/api/public/demo-slots')).toHaveLength(2);
  });

  it('shows the route error and keeps the answers', async () => {
    vi.stubGlobal('fetch', demoFetch(() => json({ error: 'Too many requests.' }, 429)));
    render(<ContactForm />);
    await toTimeStep();
    fireEvent.click(screen.getByRole('button', { name: 'Skip, just send' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many requests.');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByLabelText('Name')).toHaveValue('Asha Rao');
  });
});
