import { describe, expect, it } from 'vitest';
import { buildProgressEmail } from './progress-emails';

describe('buildProgressEmail', () => {
  it('writes manager-approval copy for intern requests', () => {
    const copy = buildProgressEmail({
      kind: 'lead_requested_review',
      companyName: 'Acme Pvt Ltd',
      itemId: 'pre-1',
      portalHref: 'https://example.test/app/manager/projects/acme/step/x',
      audience: 'lead',
    });
    expect(copy.subject).toContain('manager approval requested');
    expect(copy.text).toContain('Acme Pvt Ltd');
    expect(copy.html).toContain('Review in workspace');
  });

  it('writes client-submit copy for staff', () => {
    const copy = buildProgressEmail({
      kind: 'client_submitted',
      companyName: 'Acme Pvt Ltd',
      itemId: 'pre-1',
      portalHref: '/app/manager/projects/acme/step/x',
      audience: 'lead',
    });
    expect(copy.subject).toContain('client submitted');
  });

  it('writes board-resolution download-and-sign copy for the client', () => {
    const copy = buildProgressEmail({
      kind: 'board_resolution_shared',
      companyName: 'Acme Pvt Ltd',
      itemId: 'pre-2',
      portalHref: '/app/client/board-resolution',
      audience: 'client',
    });
    expect(copy.subject).toMatch(/download and sign/i);
    expect(copy.text).toMatch(/download and sign/i);
    expect(copy.html).toContain('Open board resolution');
  });

  it('asks the lead to act on a send-back and carries the reason (BUG-01)', () => {
    const copy = buildProgressEmail({
      kind: 'review_rejected',
      companyName: 'Acme Pvt Ltd',
      itemId: 'reg-1',
      note: 'Use the new PAN.',
      portalHref: 'https://example.test/app/intern/projects/acme/step/reg-1',
      audience: 'lead',
      sentBackToLead: true,
    });
    expect(copy.subject).toContain('was sent back to you');
    expect(copy.text).toContain('Reason: Use the new PAN.');
    expect(copy.text).toContain('ask for approval again');
  });
});
