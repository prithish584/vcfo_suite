import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

/**
 * "What is needed" with the one Ask client button (owner redesign, Dec 2026): no row has its
 * own Ask; the pop-up ticks what nobody asked for yet and sends one `ask-many` request.
 */

const mutate = vi.fn();
const inputs = {
  isPending: false,
  isError: false,
  data: {
    docs: [
      { id: 'r1', label: 'Rental agreement', status: 'To review', note: null, askedOn: '2026-12-03T10:00:00Z', askedBy: 'Asha', dueOn: null, files: [{ id: 'f1', name: 'rent.pdf', sizeBytes: 10, uploadedAt: '2026-12-04T10:00:00Z' }] },
      { id: 'r2', label: 'Bank details', status: 'Asked', note: null, askedOn: '2026-12-05T10:00:00Z', askedBy: 'Asha', dueOn: null, files: [] },
    ],
    needs: ['Electricity bill'],
    client: [],
    sbc: [],
    submittedAt: null,
    submittedBy: null,
    confirmedAt: null,
    confirmedBy: null,
  },
};

vi.mock('@/views/compliances/use-portal-needs', () => ({
  usePortalNeeds: () => ({
    specs: [
      { key: 'pan', label: 'Company PAN', kind: 'value' },
      { key: 'paper-0', label: 'Rental agreement', kind: 'document', docMatch: /rental.*agreement/i },
      { key: 'paper-1', label: 'List of services', kind: 'document', docMatch: /list.*services/i },
      { key: 'otp', label: 'OTP', kind: 'portal' },
    ],
    needs: [
      { key: 'pan', label: 'Company PAN', kind: 'value', required: true, state: 'have', value: 'ABC•••4F', from: 'Incorporation' },
      { key: 'paper-0', label: 'Rental agreement', kind: 'document', required: true, state: 'review' },
      { key: 'paper-1', label: 'List of services', kind: 'document', required: true, state: 'missing' },
      { key: 'otp', label: 'OTP', kind: 'portal', required: true, state: 'portal' },
    ],
    inputs,
  }),
}));
vi.mock('@/components/compliances/use-compliance-records', () => ({ useInputsAction: () => ({ mutate, isPending: false }) }));
vi.mock('@/components/ui/toast-saved', () => ({ toastSaved: vi.fn() }));
const onFile: { nodes: { id: string; ref: string; label: string; fileName: string; status: string; replaced: boolean; from: string; stepId?: string }[] } = { nodes: [] };
const invalidate = vi.fn(() => Promise.resolve());
vi.mock('@/hooks/use-client-documents', () => ({
  DOCS_KEY: ['client-portal', 'documents'],
  useClientDocuments: () => ({ data: onFile }),
  documentFileUrl: (ref: string, e?: string) => `/file?ref=${ref}&engagement=${e}`,
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: invalidate }) }));
vi.mock('@/lib/toast-errors', () => ({ toastError: vi.fn(), errorMessage: (_e: unknown, f?: string) => f }));

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const { RecordNeedsCard } = await import('@/views/compliances/record-work');

const subject = { kind: 'registration' as const, stepId: 'reg-4', infoRequired: ['Rental agreement', 'List of services'] };

beforeEach(() => {
  mutate.mockReset();
  invalidate.mockClear();
  onFile.nodes = [];
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
});

describe('RecordNeedsCard', () => {
  it('shows each need once with its state and only one Ask client button', () => {
    render(<RecordNeedsCard engagementId="acme" subject={subject} subjectName="GST registration" clientName="Demo Foods Pvt Ltd" />);
    const card = screen.getByRole('region', { name: 'What is needed' });
    const docs = within(card).getByRole('region', { name: 'Documents' });
    expect(within(docs).getAllByRole('listitem').map((li) => li.getAttribute('data-state'))).toEqual(['review', 'asked', 'missing', 'missing']);
    expect(within(card).getByText('Company PAN')).toBeInTheDocument();
    expect(within(card).getByText(/You do on the portal/).parentElement).toHaveTextContent('OTP');
    // One Ask client for the page; no Ask on any row.
    expect(within(card).getAllByRole('button', { name: /^Ask/ })).toHaveLength(1);
    expect(within(card).getByText('2 missing from Demo Foods Pvt Ltd')).toBeInTheDocument();
  });

  it('uploads a missing document from the row, and from a press on Missing', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 201 })));
    vi.stubGlobal('fetch', fetchMock);
    const { container } = render(<RecordNeedsCard engagementId="acme" subject={subject} subjectName="GST registration" clientName="Demo Foods Pvt Ltd" />);
    const picker = container.querySelector('input[data-need-picker]') as HTMLInputElement;
    const click = vi.spyOn(picker, 'click');
    fireEvent.click(screen.getByRole('button', { name: 'Electricity bill is missing. Upload it' }));
    expect(click).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Upload List of services' }));
    expect(click).toHaveBeenCalledTimes(2);
    const file = new File(['x'], 'services.pdf', { type: 'application/pdf' });
    await act(async () => {
      fireEvent.change(picker, { target: { files: [file] } });
    });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/compliance-inputs/upload');
    const form = init.body as FormData;
    expect([form.get('engagementId'), form.get('kind'), form.get('key'), form.get('label')]).toEqual(['acme', 'registration', 'reg-4', 'List of services']);
    expect((form.get('file') as File).name).toBe('services.pdf');
    // The card and the Documents tab both refetch.
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['client-portal', 'documents'] }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['compliance-inputs'] });
    vi.unstubAllGlobals();
  });

  it('shows a document already in the client Documents as Have, not Missing', () => {
    onFile.nodes = [{ id: 'n1', ref: 'm:1', label: 'Electricity bill', fileName: 'Electricity bill Nov.pdf', status: 'Approved', replaced: false, from: 'Incorporation', stepId: 'pre-14' }];
    render(<RecordNeedsCard engagementId="acme" subject={subject} subjectName="GST registration" clientName="Demo Foods Pvt Ltd" />);
    const row = screen.getByText('Electricity bill').closest('li')!;
    expect(row).toHaveAttribute('data-state', 'have');
    expect(within(row).getByText('In Documents · from Incorporation')).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Open Electricity bill' })).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: /Upload/ })).toBeNull();
  });

  it('accepts an upload and returns one with a reason', () => {
    render(<RecordNeedsCard engagementId="acme" subject={subject} subjectName="GST registration" clientName="Demo Foods Pvt Ltd" />);
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(mutate.mock.calls[0]![0]).toEqual({ action: 'accept', requestId: 'r1' });
    fireEvent.click(screen.getByRole('button', { name: 'Return' }));
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Stamp missing' } });
    fireEvent.submit(screen.getByLabelText('Reason').closest('form')!);
    expect(mutate.mock.calls[1]![0]).toEqual({ action: 'send-back', requestId: 'r1', reason: 'Stamp missing' });
  });

  it('opens the pop-up with the missing items ticked and sends them in one request', () => {
    render(<RecordNeedsCard engagementId="acme" subject={subject} subjectName="GST registration" clientName="Demo Foods Pvt Ltd" />);
    fireEvent.click(screen.getByRole('button', { name: 'Ask client' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('checkbox', { name: 'List of services' })).toHaveAttribute('data-state', 'checked');
    expect(within(dialog).getByRole('checkbox', { name: 'Electricity bill' })).toHaveAttribute('data-state', 'checked');
    expect(within(dialog).getByText(/Already with the client: Bank details/)).toBeInTheDocument();
    // Untick one, add one of our own.
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Electricity bill' }));
    fireEvent.change(within(dialog).getByLabelText('Add something else'), { target: { value: 'Board resolution' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect((within(dialog).getByLabelText('Message') as HTMLTextAreaElement).value).toContain('- Board resolution');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send to client' }));
    const body = mutate.mock.calls[0]![0];
    expect(body).toMatchObject({ action: 'ask-many', engagementId: 'acme', kind: 'registration', key: 'reg-4', items: ['List of services', 'Board resolution'] });
    expect(body.message).toContain('Please send these for GST registration');
    expect(body.dueOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
