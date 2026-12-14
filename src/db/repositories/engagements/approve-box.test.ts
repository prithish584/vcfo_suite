import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

/**
 * Zoho profiles Z3: approving follows the Approvals > Approve box, and nobody approves their own
 * work (the step they sent for approval, edited last, or the client-fill ask they made).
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

const { patchChecklistItem, reviewChecklistItem, requestClientFill, decideClientFillRequest, withApprovalStamps } =
  await import('./checklist-workflow');
const { NO_APPROVE_BOX, OWN_EDIT, OWN_REQUEST } = await import('@/lib/access/approve');

const manager: AuthContext = { userId: 'u-mgr', email: 'm@x.test', name: 'Mira', role: 'manager' };
const otherManager: AuthContext = { userId: 'u-mgr2', email: 'n@x.test', name: 'Nia', role: 'manager' };
const lead: AuthContext = { userId: 'u-lead', email: 'l@x.test', name: 'Lena', role: 'intern' };
const owner: AuthContext = { userId: 'u-owner', email: 'o@x.test', name: 'Omar', role: 'super_admin' };
const leadRequest = { status: 'in-progress', reviewStatus: 'reviewing', reviewSource: 'lead_manager_request' };

beforeEach(() => {
  stored = {};
  lockMessage = null;
  vi.clearAllMocks();
});

describe('server stamps who edited and who asked (Z3)', () => {
  it('stamps the signed-in person and ignores ids sent by the browser', () => {
    const out = withApprovalStamps(lead, {
      responses: { pan: 'ABCDE1234F' },
      lastEditedBy: 'u-someone-else',
      approvalRequestedBy: 'u-someone-else',
      reviewSource: 'lead_manager_request',
      reviewStatus: 'reviewing',
    });
    expect(out.lastEditedBy).toBe('u-lead');
    expect(out.approvalRequestedBy).toBe('u-lead');
  });

  it('does not stamp an approval as an edit, and drops forged ids on any patch', () => {
    const out = withApprovalStamps(manager, { reviewStatus: 'accepted', responses: { sharedAt: '2026-12-14' }, lastEditedBy: 'x' });
    expect(out.lastEditedBy).toBeUndefined();
    expect(out.approvalRequestedBy).toBeUndefined();
    expect(withApprovalStamps(manager, { notes: 'n', approvalRequestedBy: 'x' })).toEqual({ notes: 'n' });
  });

  it('stores the stamps through patchChecklistItem', async () => {
    await patchChecklistItem(lead, ENG, 'reg-1', { responses: { pan: 'ABCDE1234F' } });
    expect(stored['reg-1']).toMatchObject({ lastEditedBy: 'u-lead' });
  });
});

describe('Accept follows the Approve box and refuses own work (Z3)', () => {
  it('refuses a manager whose profile has no Approve box', async () => {
    stored = { 'reg-1': { ...leadRequest } };
    const noBox = { ...manager, access: ['approvals.view'] } as AuthContext;
    await expect(reviewChecklistItem(noBox, ENG, 'reg-1', 'accept')).rejects.toThrow(NO_APPROVE_BOX);
    await expect(reviewChecklistItem(noBox, ENG, 'reg-1', 'reject', 'No')).rejects.toThrow(NO_APPROVE_BOX);
  });

  it('accepts for a manager with the box, and for one whose keys were not loaded', async () => {
    stored = { 'reg-1': { ...leadRequest, approvalRequestedBy: 'u-lead' } };
    const withBox = { ...manager, access: ['approvals.view', 'approvals.approve'] } as AuthContext;
    const next = await reviewChecklistItem(withBox, ENG, 'reg-1', 'accept');
    expect(next['reg-1']).toMatchObject({ reviewStatus: 'accepted' });
    stored = { 'reg-1': { ...leadRequest, approvalRequestedBy: 'u-lead' } };
    await expect(reviewChecklistItem(manager, ENG, 'reg-1', 'accept')).resolves.toBeTruthy();
  });

  it('refuses the person who sent the step for approval, the super admin included', async () => {
    stored = { 'reg-1': { ...leadRequest, approvalRequestedBy: 'u-mgr' } };
    await expect(reviewChecklistItem(manager, ENG, 'reg-1', 'accept')).rejects.toThrow(OWN_REQUEST);
    stored = { 'reg-1': { ...leadRequest, approvalRequestedBy: 'u-owner' } };
    await expect(reviewChecklistItem(owner, ENG, 'reg-1', 'accept')).rejects.toThrow(OWN_REQUEST);
  });

  it('refuses the person who edited the step last, but another person may accept', async () => {
    stored = { 'reg-1': { ...leadRequest, approvalRequestedBy: 'u-lead', lastEditedBy: 'u-mgr' } };
    await expect(reviewChecklistItem(manager, ENG, 'reg-1', 'accept')).rejects.toThrow(OWN_EDIT);
    await expect(reviewChecklistItem(otherManager, ENG, 'reg-1', 'accept')).resolves.toBeTruthy();
  });

  it('still lets the editor send their own work back', async () => {
    stored = { 'reg-1': { ...leadRequest, lastEditedBy: 'u-mgr' } };
    const next = await reviewChecklistItem(manager, ENG, 'reg-1', 'reject', 'Wrong PAN.');
    expect(next['reg-1']).toMatchObject({ reviewStatus: 'rejected' });
  });

  it('does not block a step saved before the rule (no ids)', async () => {
    stored = { 'reg-1': { ...leadRequest } };
    await expect(reviewChecklistItem(manager, ENG, 'reg-1', 'accept')).resolves.toBeTruthy();
  });
});

describe('Client-fill ask follows the box and refuses own ask (Z3)', () => {
  it('refuses a decider without the box, and the person who asked', async () => {
    await requestClientFill(lead, ENG, 'reg-1', 'Please fill');
    const noBox = { ...manager, access: [] } as AuthContext;
    await expect(decideClientFillRequest(noBox, ENG, 'reg-1', 'approve')).rejects.toThrow(NO_APPROVE_BOX);
    const fill = stored['reg-1']?.clientFillRequest as { requestedBy: string };
    fill.requestedBy = 'u-mgr';
    await expect(decideClientFillRequest(manager, ENG, 'reg-1', 'approve')).rejects.toThrow(OWN_REQUEST);
    const declined = await decideClientFillRequest(manager, ENG, 'reg-1', 'decline', 'Not yet');
    expect(declined.request.status).toBe('declined');
  });
});
