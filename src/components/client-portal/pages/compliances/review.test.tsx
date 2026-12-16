import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { FilingReview } from './review';
import type { PortalFiling } from '@/lib/client-portal/compliances';

vi.mock('../../PortalProvider', () => ({ usePortal: () => ({}) }));
vi.mock('@/views/compliances/tasks/api', () => ({ useStatutory: vi.fn(), useStatutoryAction: vi.fn() }));
vi.mock('./api', () => ({ COMP_KEY: ['client-compliances'], useProofs: vi.fn() }));
vi.mock('@/components/ui/toast-saved', () => ({ toastSaved: vi.fn() }));
vi.mock('@/views/compliances/use-register', () => ({ useMayWriteFilings: () => true }));
vi.mock('@/components/compliances/FilingProofEditor', () => ({
  FilingProofEditorDialog: ({ label }: { label: string }) => <div role="dialog" aria-label={`${label} · proof and details`} />,
}));
vi.mock('@/lib/toast-errors', () => ({ toastError: vi.fn(), errorMessage: (_e: unknown, f: string) => f }));

const { ReviewActions: Actions, ReviewChips, SentBackBanner } = await import('./review');

const filing = { id: 'f1', name: 'TDS return 26Q', period: 'Q2 2026' } as unknown as PortalFiling;
function ReviewActions({ r }: { r: FilingReview }) {
  return <Actions r={r} f={filing} />;
}

type Detail = NonNullable<FilingReview['detail']>;
function review(over: Partial<FilingReview> = {}, d: Partial<Detail> = {}): FilingReview {
  const detail = {
    stage: 'in-progress',
    stageLabel: 'In progress',
    filedOn: null,
    reviewer: { id: 'k', name: 'Krishna' },
    owner: { id: 'p', name: 'Pranay' },
    reviewNote: null,
    filledBySbc: { approvedOn: null },
    can: { submit: true, approve: false, sendBack: false, assign: false, editReminders: false, upload: true },
    ...d,
  } as unknown as Detail;
  return { staff: true, detail, approved: false, hasProof: true, mayFile: true, busy: false, submit: vi.fn(), approve: vi.fn(), sendBack: vi.fn(async () => true), ...over };
}

describe('filing panel review controls', () => {
  it('shows nothing to a client', () => {
    const { container } = render(<ReviewActions r={review({ staff: false })} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('submits for review once a proof is attached', () => {
    const r = review();
    render(<ReviewActions r={r} />);
    fireEvent.click(screen.getByRole('button', { name: /Submit for review/ }));
    expect(r.submit).toHaveBeenCalled();
  });

  it('keeps Submit disabled without a proof and says why beside it', () => {
    render(<ReviewActions r={review({ hasProof: false })} />);
    const submit = screen.getByRole('button', { name: /Submit for review/ });
    expect(submit).toBeDisabled();
    // The reason is on screen (not only in a hover title) and is described to a screen reader.
    expect(screen.getByRole('button', { name: 'Add a proof file first' })).toBeInTheDocument();
    expect(submit).toHaveAttribute('aria-describedby', 'submit-why-f1');
  });

  it('shows Waiting for review to the person who submitted it', () => {
    render(<ReviewActions r={review({}, { stage: 'review', stageLabel: 'Submitted for review' } as Partial<Detail>)} />);
    expect(screen.getByRole('button', { name: 'Waiting for review' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it('lets the reviewer approve or send back with a note', () => {
    const r = review({}, { stage: 'review', can: { submit: false, approve: true, sendBack: true, assign: true, editReminders: true, upload: true } } as Partial<Detail>);
    render(<ReviewActions r={r} />);
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(r.approve).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Send back' }));
    fireEvent.change(screen.getByLabelText('What should change?'), { target: { value: 'Add challan 2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send back' }));
    expect(r.sendBack).toHaveBeenCalledWith('Add challan 2');
  });

  it('offers Resubmit and shows the note after a send-back', () => {
    const r = review({}, { stage: 'rework', stageLabel: 'Rework required', reviewNote: 'Add challan 2' } as Partial<Detail>);
    render(
      <>
        <ReviewChips r={r} />
        <SentBackBanner r={r} />
        <ReviewActions r={r} />
      </>,
    );
    expect(screen.getByText('Rework required')).toBeInTheDocument();
    expect(screen.getByText('Reviewer: Krishna')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Add challan 2');
    expect(screen.getByRole('button', { name: /Resubmit/ })).toBeEnabled();
  });

  it('offers Mark filed in the panel once the reviewer approved it', () => {
    render(<ReviewActions r={review({ approved: true })} />);
    expect(screen.queryByRole('button', { name: /Submit/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Mark filed/ }));
    expect(screen.getByRole('dialog', { name: 'TDS return 26Q · Q2 2026 · proof and details' })).toBeInTheDocument();
  });

  it('shows Approved without Mark filed to someone who may not record filings', () => {
    render(<ReviewActions r={review({ approved: true, mayFile: false })} />);
    expect(screen.getByText(/Approved · ready to file/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Mark filed/ })).toBeNull();
  });
});
