import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

/**
 * Walkthrough bugs in the checklist workflow:
 * BUG-03 a send-back on a step nobody sent for approval is refused;
 * BUG-07 a client-fill request on a step that is not open yet is refused up front;
 * BUG-09 the certificate step records the incorporation and rebuilds the calendar;
 * BUG-14 an empty paid-up capital is stored with its default.
 */

const ENG = '33333333-3333-3333-3333-333333333301';
let stored: Record<string, Record<string, unknown>> = {};

vi.mock('@/db/repositories/engagements/read', () => ({
  getEngagementById: vi.fn(async () => ({ id: ENG, checklistState: stored })),
  checklistStateFromRow: (row: { checklistState?: Record<string, never> }) => row.checklistState ?? {},
  toAppEngagement: vi.fn(() => ({ id: ENG, ownershipType: 'independent' })),
  assertEngagementAccess: vi.fn(async () => ({ ok: true })),
  leadContextFor: vi.fn(async (ctx: unknown) => ctx),
}));
const recordIncorporation = vi.fn(async () => true);
vi.mock('@/db/repositories/engagements/write', () => ({
  updateChecklistState: vi.fn(async (_ctx: unknown, _id: string, fn: (s: unknown) => Record<string, Record<string, unknown>>) => {
    stored = fn(stored);
  }),
  updateEngagement: vi.fn(),
  recordIncorporation: (...a: unknown[]) => recordIncorporation(...(a as [])),
}));
const recordAuditEvent = vi.fn();
vi.mock('@/db/repositories/audit-events', () => ({
  auditChecklistItemPatch: vi.fn(),
  recordAuditEvent: (...a: unknown[]) => recordAuditEvent(...(a as [])),
}));
const requestComplianceRegenerate = vi.fn(async () => undefined);
vi.mock('@/lib/compliance/regenerate-event', () => ({
  requestComplianceRegenerate: (...a: unknown[]) => requestComplianceRegenerate(...(a as [])),
}));

// The step order is its own module with its own tests; here each test says whether the step is open.
let lockMessage: string | null = null;
vi.mock('@/lib/checklist/checklist-step-gate', async () => {
  const actual = await vi.importActual<typeof import('@/lib/checklist/checklist-step-gate')>(
    '@/lib/checklist/checklist-step-gate',
  );
  return { ...actual, sequentialLockMessage: () => lockMessage, staffStatusLockMessage: () => lockMessage };
});
const validateStepAgainstState = vi.fn(() => ({ errors: {} as Record<string, string> }));
vi.mock('@/lib/checklist/checklist-step-validation', () => ({
  validateStepAgainstState: (...a: unknown[]) => validateStepAgainstState(...(a as [])),
}));

const { NOTHING_TO_REVIEW, patchChecklistItem, requestClientFill, reviewChecklistItem, submitDirectFlowStep } =
  await import('./checklist-workflow');
const { ChecklistStepLockedError } = await import('@/lib/checklist/checklist-step-gate');

const manager: AuthContext = { userId: 'u-mgr', email: 'm@x.test', name: 'Mira', role: 'manager' };
const lead: AuthContext = { userId: 'u-lead', email: 'l@x.test', name: 'Lena', role: 'intern' };

beforeEach(() => {
  stored = {};
  lockMessage = null;
  vi.clearAllMocks();
});

describe('send-back (BUG-03)', () => {
  it('refuses a step that was never sent for approval', async () => {
    stored = { 'reg-1': { status: 'in-progress' } };
    await expect(reviewChecklistItem(manager, ENG, 'reg-1', 'reject', 'Fix it')).rejects.toThrow(NOTHING_TO_REVIEW);
    stored = { 'reg-1': { status: 'in-progress', reviewStatus: 'accepted' } };
    await expect(reviewChecklistItem(manager, ENG, 'reg-1', 'reject', 'Fix it')).rejects.toThrow(NOTHING_TO_REVIEW);
  });

  it("sends a lead's pending request back and keeps the reason in an internal audit line", async () => {
    stored = { 'reg-1': { status: 'in-progress', reviewStatus: 'reviewing', reviewSource: 'lead_manager_request' } };
    const next = await reviewChecklistItem(manager, ENG, 'reg-1', 'reject', 'Use the new PAN.');
    expect(next).toMatchObject({ 'reg-1': { reviewStatus: 'rejected', rejectionNote: 'Use the new PAN.' } });
    expect(recordAuditEvent).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({ action: 'review.sent_back', metadata: expect.objectContaining({ reason: 'Use the new PAN.' }) }),
    );
  });
});

describe('client-fill request (BUG-07)', () => {
  it('is refused up front on a step the step order keeps closed', async () => {
    lockMessage = 'This opens after Client Details is complete.';
    await expect(requestClientFill(lead, ENG, 'reg-1')).rejects.toBeInstanceOf(ChecklistStepLockedError);
    expect(stored).toEqual({});
  });

  it('is accepted on an open step', async () => {
    const outcome = await requestClientFill(lead, ENG, 'reg-1', 'Please add the PAN.');
    expect(outcome.request.status).toBe('pending_manager');
  });
});

describe('certificate of incorporation (BUG-09)', () => {
  it('records the incorporation and rebuilds the calendar on submit', async () => {
    const outcome = await submitDirectFlowStep(lead, ENG, 'pre-12', { dateOfIncorporation: '2026-08-01' });
    expect(outcome.outcome).toBe('submitted');
    expect(recordIncorporation).toHaveBeenCalledWith(lead, ENG, { incorporationDate: '2026-08-01' });
    expect(requestComplianceRegenerate).toHaveBeenCalledWith(ENG);
  });
});

describe('paid-up capital default (BUG-14)', () => {
  it('stores the default an empty answer was validated with', async () => {
    await submitDirectFlowStep(lead, ENG, 'pre-1', { paidUpShareCapital: '' });
    expect((stored['pre-1']?.responses as Record<string, string> | undefined)?.paidUpShareCapital?.trim()).toBeTruthy();
  });
});

describe('calendar dates (BUG-15)', () => {
  it('rebuilds the calendar when a save sets a registration date', async () => {
    await patchChecklistItem(manager, ENG, 'reg-4', { responses: { gstRegistrationDate: '2026-11-25' } });
    expect(requestComplianceRegenerate).toHaveBeenCalledWith(ENG);
  });

  it('leaves the calendar alone when no date changed', async () => {
    await patchChecklistItem(manager, ENG, 'reg-4', { responses: { gstin: '29ABCDE1234F1Z5' } });
    expect(requestComplianceRegenerate).not.toHaveBeenCalled();
  });
});
