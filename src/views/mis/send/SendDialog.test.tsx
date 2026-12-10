import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const toastError = vi.fn();
const toastSuccess = vi.fn();
vi.mock('@/lib/toast-errors', () => ({ toastError: (...a: unknown[]) => toastError(...a), toastSuccess: (...a: unknown[]) => toastSuccess(...a) }));
const { SendDialog } = await import('./SendDialog');
const { SentTab } = await import('../sent/SentTab');

const VERSION = { id: 'v1', seq: 2, snapshot: { orgName: 'Acme', month: '2026-04', statement: { ebitda: 6250000 } } };
const SENDS = {
  sends: [
    {
      id: 's1',
      versionId: 'v1',
      toList: [{ email: 'founder@acme.example', name: 'Founder' }],
      ccList: [{ email: 'cfo@acme.example' }],
      bccList: [],
      subject: 'Acme | MIS March 2026',
      status: 'sent',
      error: null,
      sentAt: '2026-04-05T10:00:00Z',
    },
  ],
  last: { to: [{ email: 'founder@acme.example', name: 'Founder' }], cc: [{ email: 'cfo@acme.example' }], bcc: [] },
};
const PREVIEW = { subject: 'Acme | MIS April 2026 | EBITDA ₹62,50,000', html: '<html><body><h1>April 2026 MIS · Acme</h1></body></html>' };
const calls: Array<{ url: string; method: string; body: unknown }> = [];

function stub(post: { status: number; body: unknown }) {
  calls.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (url.endsWith('/send/preview')) return new Response(JSON.stringify(PREVIEW));
      if (init?.method === 'POST') return new Response(JSON.stringify(post.body), { status: post.status });
      if (url.includes('/send?send=')) return new Response(JSON.stringify({ id: 's2', status: 'sent', error: null }));
      if (url.includes('/sends')) return new Response(JSON.stringify(SENDS));
      if (url.includes('/versions/')) return new Response(JSON.stringify({ version: VERSION }));
      if (url.includes('/versions?')) return new Response(JSON.stringify({ versions: [VERSION] }));
      return new Response('{}');
    }),
  );
}
const wrap = (node: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>);

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
  toastError.mockClear();
  toastSuccess.mockClear();
});

describe('SendDialog', () => {
  it('fills the subject, takes last time’s people, and sends in the viewer’s views with the chosen attachments', async () => {
    stub({ status: 202, body: { ok: true, sendId: 's2', from: 'me@sbc.example' } });
    // The viewer chose views other than the defaults on the dashboard (src/hooks/use-mis-views.ts).
    window.localStorage.setItem('vcfo.mis.views.v4', 'org:mvy,clients:cost,lines:revenue');
    wrap(<SendDialog bookId="b1" month="2026-04" versionId="v1" seq={2} open onOpenChange={() => {}} />);
    await waitFor(() => expect((screen.getByLabelText('Subject') as HTMLInputElement).value).toBe('Acme | MIS April 2026 | EBITDA ₹62,50,000'));
    expect(screen.getByRole('button', { name: 'Send' })).toHaveProperty('disabled', true);
    expect(screen.queryByText('Include')).toBeNull();
    expect((screen.getByLabelText('Attach PDF') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('Attach Excel') as HTMLInputElement).checked).toBe(true);
    fireEvent.click(await screen.findByRole('button', { name: 'Same as last time' }));
    fireEvent.click(screen.getByLabelText('Attach Excel'));
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Sent to 2 people'));
    const sent = calls.find((c) => c.url === '/api/mis/books/b1/send');
    expect(sent).toMatchObject({
      method: 'POST',
      body: {
        versionId: 'v1',
        to: [{ email: 'founder@acme.example', name: 'Founder' }],
        cc: [{ email: 'cfo@acme.example', name: '' }],
        views: 'org:mvy,clients:cost,lines:revenue',
        attachPdf: true,
        attachExcel: false,
      },
    });
    expect(sent?.body).not.toHaveProperty('parts');
  });

  it('shows the email as it will be sent, and tells the preview whether a file is attached', async () => {
    stub({ status: 202, body: {} });
    wrap(<SendDialog bookId="b1" month="2026-04" versionId="v1" seq={2} open onOpenChange={() => {}} preset={{ to: [{ email: 'founder@acme.example', name: 'Founder Singh' }], cc: [], bcc: [] }} />);
    const frame = (await screen.findByTitle('Email preview')) as HTMLIFrameElement;
    expect(frame.getAttribute('srcdoc')).toBe(PREVIEW.html);
    expect(frame.getAttribute('sandbox')).toBe('');
    expect(calls.find((c) => c.url.endsWith('/send/preview'))?.body).toMatchObject({ versionId: 'v1', views: 'org:composition,clients:cost,lines:cost', attached: true });
    expect(calls.find((c) => c.url.endsWith('/send/preview'))?.body).not.toHaveProperty('greetingName');
    fireEvent.click(screen.getByLabelText('Attach PDF'));
    fireEvent.click(screen.getByLabelText('Attach Excel'));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/send/preview') && (c.body as { attached?: boolean }).attached === false)).toBe(true));
  });

  it('edits the email in its own tab, fills the client’s saved choices, and saves the changes with the send', async () => {
    stub({ status: 202, body: { ok: true, sendId: 's2', from: 'me@sbc.example' } });
    const saved = { greeting: 'Dear Acme team,', figures: ['revenue', 'ebitda', 'pat'] };
    const fetchStub = globalThis.fetch as ReturnType<typeof vi.fn>;
    const inner = fetchStub.getMockImplementation()!;
    fetchStub.mockImplementation(async (url: string, init?: RequestInit) =>
      url.endsWith('/sends') ? (calls.push({ url, method: 'GET', body: undefined }), new Response(JSON.stringify({ ...SENDS, template: saved }))) : inner(url, init),
    );
    wrap(<SendDialog bookId="b1" month="2026-04" versionId="v1" seq={2} open onOpenChange={() => {}} preset={SENDS.last} />);
    fireEvent.click(screen.getByRole('tab', { name: /Edit email/ }));
    await waitFor(() => expect((screen.getByLabelText('Greeting') as HTMLInputElement).value).toBe('Dear Acme team,'));
    expect(screen.getByRole('tab', { name: /1 change/ })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Sign-off'), { target: { value: 'Regards,\nPriya' } });
    fireEvent.click(screen.getByRole('button', { name: /Cash and bank/ }));
    fireEvent.click(screen.getByRole('button', { name: /✓ PAT/ }));
    fireEvent.click(screen.getByLabelText('Change on last month'));
    await waitFor(() =>
      expect(calls.some((c) => c.url.endsWith('/send/preview') && (c.body as { edits?: { signOff?: string } }).edits?.signOff === 'Regards,\nPriya')).toBe(true),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalled());
    expect(calls.find((c) => c.url === '/api/mis/books/b1/send')?.body).toMatchObject({
      saveTemplate: true,
      edits: { greeting: 'Dear Acme team,', signOff: 'Regards,\nPriya', figures: ['revenue', 'ebitda', 'cash'], showChange: false, showHeadline: true, showHealth: false },
    });
  });

  it('does not save the template when the sender unticks it or changed nothing', async () => {
    stub({ status: 202, body: { ok: true, sendId: 's2', from: 'me@sbc.example' } });
    wrap(<SendDialog bookId="b1" month="2026-04" versionId="v1" seq={2} open onOpenChange={() => {}} preset={SENDS.last} />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toHaveProperty('disabled', false));
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalled());
    expect(calls.find((c) => c.url === '/api/mis/books/b1/send')?.body).toMatchObject({ saveTemplate: false });
    expect(screen.getByLabelText(/Save these email choices for Acme/)).toBeTruthy();
  });

  it('offers to connect Outlook when it is not linked', async () => {
    stub({ status: 409, body: { error: 'outlook_not_connected' } });
    wrap(<SendDialog bookId="b1" month="2026-04" versionId="v1" seq={2} open onOpenChange={() => {}} preset={SENDS.last} />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toHaveProperty('disabled', false));
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('link', { name: 'Connect Outlook' })).toBeTruthy();
    expect(toastError).toHaveBeenCalledWith('Could not send', 'Connect your Outlook first.');
  });
});

describe('SentTab', () => {
  it('lists each email with its people and status, and Send again opens the dialog with them', async () => {
    stub({ status: 202, body: {} });
    wrap(<SentTab bookId="b1" month="2026-04" />);
    expect(await screen.findByText('Acme | MIS March 2026')).toBeTruthy();
    expect(screen.getByText(/To Founder · Cc cfo@acme.example/)).toBeTruthy();
    expect(screen.getByText('Sent')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Send again' }));
    expect(await screen.findByText('Send MIS email')).toBeTruthy();
    expect(screen.getAllByTitle('founder@acme.example').length).toBeGreaterThan(0);
  });
});
