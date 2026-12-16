import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

/**
 * The SRN write-back when the run URL names the engagement by its slug (API.md accepts uuid, legacy
 * id or slug). The checklist lookup and save must get the uuid the run repository resolved, never
 * the slug: Postgres refuses a slug as a uuid and the write-back used to report `checklist_refused`.
 */

const UUID = '44444444-4444-4444-8444-444444444404';
const RUN = '55555555-5555-4555-8555-555555555505';
const CTX: AuthContext = { userId: 'user-intern', email: 'lead@vcfo.local', name: 'Lead', role: 'intern' };

const getEngagementById = vi.fn();
const applyChecklistPatch = vi.fn();
const updateAgentRun = vi.fn();

vi.mock('@/db/repositories/engagements', () => ({
  getEngagementById: (...a: unknown[]) => getEngagementById(...a),
  checklistStateFromRow: (row: { state: unknown }) => row.state,
  assertEngagementAccess: vi.fn(),
}));
vi.mock('@/lib/incorporation/apply-checklist-patch', () => ({ applyChecklistPatch: (...a: unknown[]) => applyChecklistPatch(...a) }));
vi.mock('@/db/repositories/assist-agent-runs', () => ({
  updateAgentRun: (...a: unknown[]) => updateAgentRun(...a),
  getAgentRun: vi.fn(),
  createAgentRun: vi.fn(),
  AssistAgentAccessError: class extends Error {},
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/api/assist-profile', () => ({ assistProfileFor: vi.fn() }));

const { recordRunSrn } = await import('./record-srn');
const { updateAgentRunOp } = await import('./run-ops');

beforeEach(() => {
  vi.clearAllMocks();
  getEngagementById.mockImplementation(async (_ctx: AuthContext, id: string) => (id === UUID ? { id: UUID, state: { 'pre-4': { responses: {} } } } : Promise.reject(new Error('invalid input syntax for type uuid'))));
  applyChecklistPatch.mockResolvedValue({});
});

describe('SRN write-back by engagement slug', () => {
  it('recordRunSrn reads and saves the checklist by the uuid', async () => {
    expect(await recordRunSrn(CTX, UUID, 'spice-a', 'AA1234567')).toEqual({ recorded: true, stepId: 'pre-4', field: 'acknowledgementNumber' });
    expect(applyChecklistPatch).toHaveBeenCalledWith(CTX, UUID, 'pre-4', { responses: { acknowledgementNumber: 'AA1234567' } });
  });

  it('recordRunSrn keeps a different number the lead typed', async () => {
    getEngagementById.mockResolvedValueOnce({ id: UUID, state: { 'pre-4': { responses: { acknowledgementNumber: 'BB7654321' } } } });
    expect(await recordRunSrn(CTX, UUID, 'spice-a', 'AA1234567')).toEqual({ recorded: false, reason: 'srn_differs' });
    expect(applyChecklistPatch).not.toHaveBeenCalled();
  });

  it('a run finished under a slug records the SRN through the resolved uuid', async () => {
    updateAgentRun.mockResolvedValue({ run: { id: RUN, status: 'done', srn: 'AA1234567', subAgent: 'spice-a' }, finished: true, engagementDbId: UUID });
    const out = await updateAgentRunOp(CTX, 'acme-labs', RUN, { status: 'done', srn: 'AA1234567' }, { ip: 'unknown' });
    expect(updateAgentRun).toHaveBeenCalledWith(CTX, 'acme-labs', RUN, expect.objectContaining({ status: 'done' }), expect.objectContaining({ ip: 'unknown' }));
    expect(out.body.srnWriteBack).toEqual({ recorded: true, stepId: 'pre-4', field: 'acknowledgementNumber' });
    expect(getEngagementById).toHaveBeenCalledWith(CTX, UUID);
    expect(applyChecklistPatch.mock.calls[0]![1]).toBe(UUID);
  });
});
