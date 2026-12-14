import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/db/client', () => ({ db: {} }));

const repo = vi.hoisted(() => ({
  systemApprovalActor: vi.fn(),
  systemApprovalLinkTarget: vi.fn(),
  systemApprovalLinkUsed: vi.fn(),
  systemUseApprovalLink: vi.fn(),
  systemStepsWaitingSince: vi.fn(),
}));
const eng = vi.hoisted(() => ({ getEngagementById: vi.fn() }));
const decide = vi.hoisted(() => ({ reviewStepAndNotify: vi.fn(), reviewBoardResolutionAndNotify: vi.fn() }));
const audit = vi.hoisted(() => ({ recordAuditEvent: vi.fn() }));

vi.mock('@/db/repositories/approval-flow', () => repo);
vi.mock('@/db/repositories/engagements', async () => ({
  getEngagementById: eng.getEngagementById,
  checklistStateFromRow: (row: { checklistState: Record<string, unknown> }) => row.checklistState,
  NOTHING_TO_REVIEW: 'nothing_to_review',
}));
vi.mock('@/lib/approvals/decide-step', () => decide);
vi.mock('@/db/repositories/audit-events', () => audit);

import { keyForApiRequest } from '@/lib/access/paths';
import { signApprovalLink } from './action-token';
import { actOnApprovalLink, viewApprovalLink } from './approval-link-act';

const SINCE = '2026-12-10T05:00:00.000Z';
const ENG = '11111111-1111-4111-8111-111111111111';
const REVIEW_KEY = keyForApiRequest(`/api/engagements/${ENG}/checklist/review`, 'POST');
const ctx = { userId: 'p-1', email: 'm@example.test', name: 'M', role: 'manager' as const, access: REVIEW_KEY ? [REVIEW_KEY] : [] };
const token = (action: 'accept' | 'reject', stepId = 'post-4') =>
  signApprovalLink({ approverId: 'p-1', engagementDbId: ENG, stepId, action, since: SINCE });
const waitingRow = (stepId = 'post-4', since = SINCE) => ({
  companyName: 'Acme',
  checklistState: { [stepId]: { reviewStatus: 'reviewing', clientSubmittedAt: since } },
});

describe('approve from email (Q12)', () => {
  beforeEach(() => {
    process.env.AUTH_SECRET = 'test-secret';
    vi.clearAllMocks();
    repo.systemApprovalActor.mockResolvedValue({ ctx, mustChangePassword: false });
    repo.systemUseApprovalLink.mockResolvedValue(true);
    repo.systemApprovalLinkTarget.mockResolvedValue({ companyName: 'Acme', stepTitle: 'Step', stillWaiting: true });
    repo.systemApprovalLinkUsed.mockResolvedValue(false);
    repo.systemStepsWaitingSince.mockResolvedValue(new Map([['post-4', SINCE]]));
    eng.getEngagementById.mockResolvedValue(waitingRow());
    decide.reviewStepAndNotify.mockResolvedValue({});
    decide.reviewBoardResolutionAndNotify.mockResolvedValue({});
  });

  it('the confirm page read changes nothing', async () => {
    const view = await viewApprovalLink(token('accept'));
    expect(view.ok).toBe(true);
    expect(repo.systemUseApprovalLink).not.toHaveBeenCalled();
    expect(decide.reviewStepAndNotify).not.toHaveBeenCalled();
  });

  it('refuses a tampered or junk token before any lookup', async () => {
    expect(await actOnApprovalLink(`${token('accept')}x`, null)).toEqual({ ok: false, reason: 'invalid' });
    expect(await viewApprovalLink('nope')).toEqual({ ok: false, reason: 'invalid' });
    expect(repo.systemApprovalActor).not.toHaveBeenCalled();
  });

  it('needs a reason to send back', async () => {
    expect(await actOnApprovalLink(token('reject'), '   ')).toEqual({ ok: false, reason: 'reason_required' });
    expect(repo.systemApprovalActor).not.toHaveBeenCalled();
  });

  it('refuses a person who can no longer approve, or must change their password', async () => {
    repo.systemApprovalActor.mockResolvedValueOnce(null);
    expect(await actOnApprovalLink(token('accept'), null)).toEqual({ ok: false, reason: 'no_access' });
    repo.systemApprovalActor.mockResolvedValueOnce({ ctx, mustChangePassword: true });
    expect(await actOnApprovalLink(token('accept'), null)).toEqual({ ok: false, reason: 'sign_in' });
    expect(decide.reviewStepAndNotify).not.toHaveBeenCalled();
  });

  it('refuses when the module key for review was taken away', async () => {
    repo.systemApprovalActor.mockResolvedValueOnce({ ctx: { ...ctx, access: [] }, mustChangePassword: false });
    expect(await actOnApprovalLink(token('accept'), null)).toEqual({ ok: false, reason: 'no_access' });
  });

  it('refuses when the engagement is out of scope', async () => {
    eng.getEngagementById.mockResolvedValueOnce(null);
    expect(await actOnApprovalLink(token('accept'), null)).toEqual({ ok: false, reason: 'no_access' });
    expect(audit.recordAuditEvent).toHaveBeenCalledWith(ctx, expect.objectContaining({ result: 'denied' }));
  });

  it('refuses when the step already moved on or was asked again', async () => {
    eng.getEngagementById.mockResolvedValueOnce({ companyName: 'Acme', checklistState: { 'post-4': { reviewStatus: 'accepted' } } });
    expect(await actOnApprovalLink(token('accept'), null)).toEqual({ ok: false, reason: 'moved' });
    eng.getEngagementById.mockResolvedValueOnce(waitingRow('post-4', '2026-12-11T00:00:00.000Z'));
    expect(await actOnApprovalLink(token('accept'), null)).toEqual({ ok: false, reason: 'moved' });
    expect(repo.systemUseApprovalLink).not.toHaveBeenCalled();
  });

  it('refuses to approve own work before the link is used; Send back still works (Z3)', async () => {
    const own = { companyName: 'Acme', checklistState: { 'post-4': { reviewStatus: 'reviewing', clientSubmittedAt: SINCE, lastEditedBy: 'p-1' } } };
    eng.getEngagementById.mockResolvedValueOnce(own);
    expect(await actOnApprovalLink(token('accept'), null)).toEqual({ ok: false, reason: 'own_work' });
    expect(repo.systemUseApprovalLink).not.toHaveBeenCalled();
    expect(decide.reviewStepAndNotify).not.toHaveBeenCalled();
    eng.getEngagementById.mockResolvedValueOnce(own);
    expect(await actOnApprovalLink(token('reject'), 'Wrong PAN')).toMatchObject({ ok: true, action: 'reject' });
  });

  it('acts once: a used link is refused and nothing is decided', async () => {
    repo.systemUseApprovalLink.mockResolvedValueOnce(false);
    expect(await actOnApprovalLink(token('accept'), null)).toEqual({ ok: false, reason: 'used' });
    expect(decide.reviewStepAndNotify).not.toHaveBeenCalled();
  });

  it('accepts and sends back through the same decision as the step buttons, and audits it', async () => {
    expect(await actOnApprovalLink(token('accept'), null)).toMatchObject({ ok: true, action: 'accept' });
    expect(decide.reviewStepAndNotify).toHaveBeenCalledWith(ctx, ENG, 'post-4', 'accept', null);
    expect(await actOnApprovalLink(token('reject'), 'Wrong PAN')).toMatchObject({ ok: true, action: 'reject' });
    expect(decide.reviewStepAndNotify).toHaveBeenLastCalledWith(ctx, ENG, 'post-4', 'reject', 'Wrong PAN');
    expect(audit.recordAuditEvent).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ action: 'checklist.review_email_link', summary: 'Sent back from an email link' }),
    );
  });

  it('routes the board resolution step to its own decision', async () => {
    eng.getEngagementById.mockResolvedValueOnce(waitingRow('pre-2'));
    expect(await actOnApprovalLink(token('accept', 'pre-2'), null)).toMatchObject({ ok: true });
    expect(decide.reviewBoardResolutionAndNotify).toHaveBeenCalledWith(ctx, ENG, 'accept', null);
  });

  it('reports a failure while the step still waits, and success when only a later notice failed', async () => {
    decide.reviewStepAndNotify.mockRejectedValueOnce(new Error('db down'));
    expect(await actOnApprovalLink(token('accept'), null)).toEqual({ ok: false, reason: 'failed' });
    decide.reviewStepAndNotify.mockRejectedValueOnce(new Error('notice failed'));
    repo.systemStepsWaitingSince.mockResolvedValueOnce(new Map());
    expect(await actOnApprovalLink(token('accept'), null)).toMatchObject({ ok: true, action: 'accept' });
  });
});
