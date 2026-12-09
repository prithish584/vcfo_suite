// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppRole, AuthContext } from '@/auth/guards';

/**
 * GET and PUT /api/engagements/:id/onboarding and POST …/build-calendar: staff only, every read and
 * write through the scoped onboarding repository, and the repository's errors as HTTP statuses.
 */

let caller: AuthContext | null = null;
vi.mock('@/auth/guards', () => ({
  requireAnyRole: async (...roles: AppRole[]) => {
    if (!caller) return { ok: false, status: 401, error: 'Unauthorized' };
    if (roles.includes(caller.role)) return { ok: true, ctx: caller };
    return { ok: false, status: 403, error: 'Forbidden' };
  },
}));

const recordAuditEvent = vi.fn(async () => undefined);
vi.mock('@/db/repositories/audit-events', () => ({ recordAuditEvent: (...a: unknown[]) => recordAuditEvent(...(a as [])) }));
// The profile that follows the registrations has its own tests; here nothing changes.
vi.mock('@/db/repositories/engagement-obligations', () => ({
  applyRegistrationsHeldProfile: async () => ({ changed: false, written: 0, removed: 0, keptManual: [] }),
}));

const state = { engagementId: 'eng-1', companyName: 'Acme India', onboarding: null, canEdit: true, canPublish: false };
const repo = {
  getOnboarding: vi.fn(),
  onboardingCalendarCounts: vi.fn(),
  applyOnboardingStart: vi.fn(),
  markOnboardingStep: vi.fn(),
  setEvidenceRoot: vi.fn(),
  markOnboardingLive: vi.fn(),
  buildOnboardingCalendar: vi.fn(),
};
vi.mock('@/db/repositories/engagement-onboarding', () => ({
  getOnboarding: (...a: unknown[]) => repo.getOnboarding(...a),
  onboardingCalendarCounts: (...a: unknown[]) => repo.onboardingCalendarCounts(...a),
  applyOnboardingStart: (...a: unknown[]) => repo.applyOnboardingStart(...a),
  markOnboardingStep: (...a: unknown[]) => repo.markOnboardingStep(...a),
  setEvidenceRoot: (...a: unknown[]) => repo.setEvidenceRoot(...a),
  markOnboardingLive: (...a: unknown[]) => repo.markOnboardingLive(...a),
  buildOnboardingCalendar: (...a: unknown[]) => repo.buildOnboardingCalendar(...a),
}));

const { GET, PUT } = await import('../../../app/api/engagements/[id]/onboarding/route');
const { POST } = await import('../../../app/api/engagements/[id]/onboarding/build-calendar/route');

const lead: AuthContext = { userId: 'u-lead', email: 'l@x.test', name: 'Lead', role: 'intern', internId: 'i-1' };
const params = { params: Promise.resolve({ id: 'eng-1' }) };
const put = (body: unknown) =>
  PUT(new Request('http://x/api/engagements/eng-1/onboarding', { method: 'PUT', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }), params);

beforeEach(() => {
  vi.clearAllMocks();
  caller = lead;
  repo.getOnboarding.mockResolvedValue(state);
  repo.onboardingCalendarCounts.mockResolvedValue([]);
  repo.applyOnboardingStart.mockResolvedValue(state);
  repo.markOnboardingStep.mockResolvedValue(state);
  repo.markOnboardingLive.mockResolvedValue(state);
  repo.buildOnboardingCalendar.mockResolvedValue({ counts: [], onboarding: state });
});

describe('GET', () => {
  it('refuses a client before reading anything', async () => {
    caller = { userId: 'c1', email: 'c@x.test', name: 'Client', role: 'client', clientId: 'cl-1' };
    expect((await GET(new Request('http://x'), params)).status).toBe(403);
    expect(repo.getOnboarding).not.toHaveBeenCalled();
  });

  it('answers 404 when the project is out of reach, else the onboarding and the calendar', async () => {
    repo.getOnboarding.mockResolvedValueOnce(null);
    expect((await GET(new Request('http://x'), params)).status).toBe(404);
    const res = await GET(new Request('http://x'), params);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ onboarding: state, calendar: [] });
    expect(repo.getOnboarding).toHaveBeenCalledWith(lead, 'eng-1');
  });
});

describe('PUT', () => {
  it('applies a start point with the track-from date moved to the 1st, and audits it', async () => {
    const res = await put({ action: 'start', startPoint: 'compliances', incorporationDate: '2021-06-14', trackFrom: '2026-04-17' });
    expect(res.status).toBe(200);
    expect(repo.applyOnboardingStart).toHaveBeenCalledWith(lead, 'eng-1', {
      startPoint: 'compliances',
      incorporationDate: '2021-06-14',
      trackFrom: '2026-04-01',
    });
    expect(recordAuditEvent).toHaveBeenCalledWith(lead, expect.objectContaining({ action: 'onboarding.start', engagementId: 'eng-1' }));
  });

  it('refuses a bad body and Mark live as a plain step', async () => {
    expect((await put({ action: 'start', startPoint: 'later' })).status).toBe(400);
    expect((await put({ action: 'step', key: 'live', status: 'done' })).status).toBe(400);
    expect((await put({ action: 'start', startPoint: 'compliances', incorporationDate: '2021-02-30' })).status).toBe(400);
    expect(repo.applyOnboardingStart).not.toHaveBeenCalled();
    expect(repo.markOnboardingStep).not.toHaveBeenCalled();
  });

  it('maps the repository errors to 403, 404 and 400', async () => {
    repo.markOnboardingLive.mockRejectedValueOnce(new Error('not_permitted'));
    expect((await put({ action: 'live' })).status).toBe(403);
    repo.markOnboardingStep.mockRejectedValueOnce(new Error('not_found'));
    expect((await put({ action: 'step', key: 'calendar', status: 'done' })).status).toBe(404);
    repo.applyOnboardingStart.mockRejectedValueOnce(new Error('incorporation_date_required'));
    const res = await put({ action: 'start', startPoint: 'registrations' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'incorporation_date_required' });
    expect(recordAuditEvent).not.toHaveBeenCalled();
  });
});

describe('POST build-calendar', () => {
  it('builds through the repository and returns the counts', async () => {
    const res = await POST(new Request('http://x', { method: 'POST' }), params);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ onboarding: state, calendar: [] });
    expect(repo.buildOnboardingCalendar).toHaveBeenCalledWith(lead, 'eng-1');
  });
});
