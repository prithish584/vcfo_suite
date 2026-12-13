import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

/**
 * `onboarding.status` (client onboarding M5): a T0 read for staff. Named for one client it gives
 * the project's start and steps through the scoped onboarding repository; with no client it counts
 * the register's projects, for admins and managers only.
 */

const getOnboarding = vi.fn();
const listRegisterProjects = vi.fn();
vi.mock('@/db/repositories/engagement-onboarding', () => ({ getOnboarding: (...a: unknown[]) => getOnboarding(...a) }));
vi.mock('@/db/repositories/onboarding-register', () => ({ listRegisterProjects: (...a: unknown[]) => listRegisterProjects(...a) }));

const { onboardingStatus: action } = await import('./status');

const admin: AuthContext = { userId: 'u-admin', email: 'a@x.test', name: 'Asha', role: 'admin' };
const manager: AuthContext = { userId: 'u-mgr', email: 'm@x.test', name: 'Mira', role: 'manager' };
const lead: AuthContext = { userId: 'u-lead', email: 'l@x.test', name: 'Lena', role: 'intern', internId: 'i-lena' };
const actx = (auth: AuthContext) => ({ auth, engagementId: null, conversationId: 'c', runId: 'r', now: new Date('2026-12-09T10:00:00Z'), via: 'ask' as const });

const state = (over: Record<string, unknown> = {}) => ({
  engagementId: 'eng-1',
  companyName: 'Nimbus Softworks India Private Limited',
  slug: 'acme',
  stage: 'Operational Readiness',
  startPoint: 'compliances',
  incorporationDate: '2019-03-15',
  complianceStartOn: '2026-04-01',
  cin: null,
  pan: null,
  registrations: [],
  onboarding: {
    startPhase: 'compliances',
    status: 'in_progress',
    steps: { start: { status: 'done' }, registrations: { status: 'done' }, import: { status: 'skipped' } },
    evidenceRoot: null,
    createdAt: '2026-12-09T09:00:00Z',
    updatedAt: '2026-12-09T09:00:00Z',
    liveAt: null,
  },
  canEdit: true,
  canPublish: true,
  ...over,
});

const project = (companyName: string, status: 'live' | 'in_progress' | null) => ({
  id: companyName,
  companyName,
  onboarding: status ? { status, steps: {}, liveAt: null } : null,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('onboarding.status', () => {
  it('is a T0 read every staff role has, and no client', () => {
    expect(action.tier).toBe('T0');
    expect(action.roles).toEqual(expect.arrayContaining(['super_admin', 'admin', 'manager', 'intern']));
    expect(action.roles).not.toContain('client');
  });

  it("gives one project's start, track-from month and steps, the open ones first by name, with a link to its onboarding page", async () => {
    getOnboarding.mockResolvedValue(state());
    const out = await action.execute(actx(manager), action.input.parse({ engagementId: 'eng-1' }));
    expect(getOnboarding).toHaveBeenCalledWith(manager, 'eng-1');
    expect(out).toEqual({
      ok: true,
      summary:
        'Nimbus Softworks India Private Limited: Compliances start, live from 1 Apr 2026. In progress. 5 onboarding steps open: Compliance profile, Build calendar, Past filings (before go-live), Evidence, Mark live. Done: Start point, Registrations held. Skipped: Import tracker.',
      href: '/app/manager/projects/acme/onboarding',
    });
  });

  it('says when a project is live, and links a lead to the lead page', async () => {
    getOnboarding.mockResolvedValue(state({ onboarding: { ...state().onboarding, status: 'live', liveAt: '2026-12-09T10:00:00Z' } }));
    const out = await action.execute(actx(lead), action.input.parse({ engagementId: 'eng-1' }));
    expect(out).toMatchObject({ ok: true, summary: expect.stringMatching(/Live since 9 Dec 2026\.$/), href: '/app/lead/engagements/acme/onboarding' });
  });

  it('says when onboarding has not started', async () => {
    getOnboarding.mockResolvedValue(state({ onboarding: null, startPoint: 'incorporation' }));
    const out = await action.execute(actx(admin), action.input.parse({ engagementId: 'eng-1' }));
    expect(out).toMatchObject({ ok: true, summary: 'Nimbus Softworks India Private Limited: Incorporation start. Onboarding has not started for this project.' });
  });

  it('refuses a project out of reach', async () => {
    getOnboarding.mockResolvedValue(null);
    expect(await action.execute(actx(lead), action.input.parse({ engagementId: 'eng-x' }))).toEqual({ ok: false, error: 'This project is not available.' });
  });

  it('counts the register for an admin, naming those in onboarding', async () => {
    listRegisterProjects.mockResolvedValue([project('Acme', 'in_progress'), project('Acme', 'live'), project('Zeta', null)]);
    const out = await action.execute(actx(admin), action.input.parse({}));
    expect(listRegisterProjects).toHaveBeenCalledWith(admin);
    expect(out).toEqual({ ok: true, summary: '3 projects: 1 live, 1 in onboarding, 1 not started. In onboarding: Acme.', href: '/app/admin/onboarding' });
  });

  it('asks a lead to name a client instead of counting the firm', async () => {
    const out = await action.execute(actx(lead), action.input.parse({}));
    expect(out).toEqual({ ok: false, error: 'Name the client whose onboarding you want to see.' });
    expect(listRegisterProjects).not.toHaveBeenCalled();
  });
});
