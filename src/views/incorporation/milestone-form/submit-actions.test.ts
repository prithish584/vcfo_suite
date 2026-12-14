import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  request: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('@/lib/projects/engagements-db', () => ({ requestBoardResolutionApprovalInDb: h.request }));
vi.mock('@/lib/toast-errors', () => ({
  toastSuccess: h.toastSuccess,
  toastError: h.toastError,
  errorMessage: (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback),
}));

import { createSubmitActions } from './submit-actions';
import type { MilestoneFormCtx } from './types';

function ctxFor(itemId: string, overrides: Partial<MilestoneFormCtx> = {}) {
  const ctx = {
    item: { id: itemId, title: 'Draft Board Resolution' },
    updateItem: vi.fn(async () => {}),
    refreshEngagementChecklist: vi.fn(async () => {}),
    engagement: { id: 'eng-1' },
    scopeId: 'eng-1',
    directFlow: false,
    internWorkspace: true,
    uploadingField: null,
    isPre1: false,
    draft: { boardResolutionDraftGeneratedAt: '2026-12-12' },
    pre1Draft: {},
    itemState: { status: 'in-progress' },
    validateStep: () => ({ ok: true, errors: {}, warnings: {} }),
    isInternDeliveryStep: false,
    clearDebounce: vi.fn(),
    saveInFlightRef: { current: false },
    pendingAfterFlightRef: { current: null },
    setFieldErrors: vi.fn(),
    setFieldWarnings: vi.fn(),
    setSubmitting: vi.fn(),
    setDraft: vi.fn(),
    navigateInternAfterLastTab: vi.fn(),
    ...overrides,
  };
  return ctx as unknown as MilestoneFormCtx & typeof ctx;
}

describe('lead Submit on the board resolution (pre-2)', () => {
  beforeEach(() => {
    h.request.mockReset();
    h.toastSuccess.mockReset();
    h.toastError.mockReset();
  });

  it('sends it through the approval request, not a plain save with request flags', async () => {
    h.request.mockResolvedValue({});
    const ctx = ctxFor('pre-2');
    await createSubmitActions(ctx).handleInternSubmit();

    expect(ctx.updateItem).toHaveBeenCalledWith('eng-1', 'pre-2', { responses: ctx.draft });
    expect(h.request).toHaveBeenCalledWith('eng-1');
    expect(ctx.refreshEngagementChecklist).toHaveBeenCalledWith('eng-1');
    expect(h.toastSuccess).toHaveBeenCalledWith('Sent for manager approval', expect.any(String), expect.anything());
  });

  it('shows the refusal instead of claiming it was sent', async () => {
    h.request.mockRejectedValue(
      Object.assign(new Error('This data is missing: NIC code.'), {
        ok: false,
        error: 'This data is missing: NIC code.',
        code: 'BOARD_RESOLUTION_MISSING_FIELDS',
      }),
    );
    const ctx = ctxFor('pre-2');
    await createSubmitActions(ctx).handleInternSubmit();

    expect(h.toastSuccess).not.toHaveBeenCalled();
    expect(h.toastError).toHaveBeenCalledWith(expect.any(String), 'This data is missing: NIC code.');
  });

  it('keeps the lead request patch on other approval steps', async () => {
    const ctx = ctxFor('post-7');
    await createSubmitActions(ctx).handleInternSubmit();

    expect(h.request).not.toHaveBeenCalled();
    expect(ctx.updateItem).toHaveBeenCalledWith(
      'eng-1',
      'post-7',
      expect.objectContaining({ reviewSource: 'lead_manager_request', reviewStatus: 'reviewing' }),
    );
  });
});
