import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { FilingReview } from './review';
import type { PortalFiling } from '@/lib/client-portal/compliances';

vi.mock('../../PortalProvider', () => ({ usePortal: () => ({}) }));
vi.mock('@/views/compliances/tasks/api', () => ({ useStatutory: vi.fn(), useStatutoryAction: vi.fn() }));
vi.mock('./api', () => ({ COMP_KEY: ['client-compliances'], useProofs: vi.fn() }));
vi.mock('@/components/ui/toast-saved', () => ({ toastSaved: vi.fn() }));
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
    can: { submit: true, approve: false, sendBack: false, assign: false, editReminders: false, upload: true, chooseRoute: false, clientApprove: false, sendFiling: false },
    chain: { step: 'prepare', label: 'In progress', nextActor: null, adminRoute: null, defaultRoute: 'direct', filingOn: null, filingSentBy: null, clientNote: null },
    ...d,
  } as unknown as Detail;
  return { staff: true, detail, approved: false, hasProof: true, hasFilingProof: true, busy: false, submit: vi.fn(), approve: vi.fn(), sendBack: vi.fn(async () => true), sendFiling: vi.fn(), ...over };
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
    render(<ReviewActions r={review({}, { stage: 'review', stageLabel: 'Submitted for review', chain: { step: 'manager', label: 'Manager review', nextActor: 'Manager', adminRoute: null, defaultRoute: 'direct', filingOn: null, filingSentBy: null, clientNote: null } } as Partial<Detail>)} />);
    expect(screen.getByRole('button', { name: 'Waiting for review' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it('lets the reviewer approve or send back with a note', () => {
    const r = review({}, { stage: 'review', chain: { step: 'manager', label: 'Manager review', nextActor: 'Manager', adminRoute: null, defaultRoute: 'direct', filingOn: null, filingSentBy: null, clientNote: null }, can: { submit: false, approve: true, sendBack: true, assign: true, editReminders: true, upload: true } } as Partial<Detail>);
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

  it('shows Approved to someone who does not send the filing details', () => {
    render(<ReviewActions r={review({ approved: true })} />);
    expect(screen.getByText(/Approved · ready to file/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Submit/ })).toBeNull();
  });

  it('offers Send filing details once approved, for the person who files', () => {
    const can = { submit: false, approve: false, sendBack: false, assign: false, editReminders: false, upload: true, chooseRoute: false, clientApprove: false, sendFiling: true };
    render(<ReviewActions r={review({ approved: true }, { can } as Partial<Detail>)} />);
    fireEvent.click(screen.getByRole('button', { name: /Send filing details/ }));
    expect(screen.getByRole('button', { name: 'Send for check' })).toBeInTheDocument();
  });

  it('lets the admin file direct or send to the client, and remember the choice', () => {
    const can = { submit: false, approve: true, sendBack: true, assign: true, editReminders: true, upload: true, chooseRoute: true, clientApprove: false, sendFiling: false };
    const r = review({}, { stage: 'review', can, chain: { step: 'admin', label: 'Admin approval', nextActor: 'Admin', adminRoute: null, defaultRoute: 'client', filingOn: null, filingSentBy: null, clientNote: null } } as Partial<Detail>);
    render(<ReviewActions r={r} />);
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Send to the client/ }));
    expect(r.approve).toHaveBeenCalledWith('client', true);
    fireEvent.click(screen.getByRole('button', { name: /File direct/ }));
    expect(r.approve).toHaveBeenCalledWith('direct', true);
  });

  it('shows the filing check as Approve filing details', () => {
    const can = { submit: false, approve: true, sendBack: true, assign: true, editReminders: true, upload: true, chooseRoute: false, clientApprove: false, sendFiling: false };
    const r = review({}, { stage: 'review', can, chain: { step: 'filing', label: 'Filing check', nextActor: 'Manager', adminRoute: 'direct', defaultRoute: 'direct', filingOn: '2026-12-10', filingSentBy: 'p', clientNote: null } } as Partial<Detail>);
    render(<ReviewActions r={r} />);
    fireEvent.click(screen.getByRole('button', { name: 'Approve filing details' }));
    expect(r.approve).toHaveBeenCalled();
  });
});
