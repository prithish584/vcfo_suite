import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuthContext } from '@/auth/guards';

/**
 * Who sees and changes a project's onboarding (client onboarding M1). Staff who reach the project
 * read it and edit it; only admins and managers mark it live; a client, or a chat read copy, never
 * writes. Applying a start point moves the stage, records the dates and asks for the calendar.
 */

type Row = Record<string, unknown>;

/** The onboarding row the next reads return; null = onboarding not started. */
let onboardingRow: Row | null = null;
const inserted: Row[] = [];
const updated: Row[] = [];

/** Chainable stub: every builder method returns a thenable resolving to `rows()`. */
function chain(rows: () => unknown[]): unknown {
  const self: Record<string, unknown> = {
    then: (resolve: (value: unknown[]) => unknown) => resolve(rows()),
  };
  for (const m of ['from', 'where', 'limit', 'orderBy', 'returning', 'for', 'leftJoin', 'groupBy']) {
    self[m] = () => self;
  }
  return self;
}

const rowNow = () => (onboardingRow ? [onboardingRow] : []);

const tx = {
  select: () => chain(rowNow),
  insert: () => ({
    values: (v: Row) => {
      inserted.push(v);
      onboardingRow = { createdAt: new Date('2026-12-01'), updatedAt: new Date('2026-12-01'), liveAt: null, ...v };
      return chain(() => []);
    },
  }),
  update: () => ({
    set: (v: Row) => {
      updated.push(v);
      onboardingRow = { ...(onboardingRow ?? {}), ...v };
      return chain(() => []);
    },
  }),
};

vi.mock('server-only', () => ({}));

vi.mock('@/db/client', () => ({
  db: {
    select: () => chain(rowNow),
    transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  },
}));

const engagement: Row = {
  id: '11111111-1111-4111-8111-111111111111',
  companyName: 'Nimbus Softworks India Private Limited',
  slug: 'acme',
  stage: 'Pre-Incorporation',
  incorporationDate: null,
  complianceStartOn: null,
  expectedCoiOn: null,
  subsidiaryLegalName: null,
  checklistState: {},
};
/** The engagement ids each role reaches; admins reach every project. */
let reachableFor: (ctx: AuthContext) => boolean = () => true;
const getEngagementById = vi.fn(async (ctx: AuthContext) => (reachableFor(ctx) ? { ...engagement } : null));
vi.mock('@/db/repositories/engagements/read', () => ({
  getEngagementById: (ctx: AuthContext) => getEngagementById(ctx),
  checklistStateFromRow: (row: Row) => (row.checklistState ?? {}) as Record<string, unknown>,
}));

const updateChecklistState = vi.fn(async (_ctx: AuthContext, _id: string, fn: (s: Record<string, unknown>) => Record<string, unknown>) => fn({}));
const updateEngagement = vi.fn(async (_ctx: AuthContext, _id: string, patch: Row) => {
  Object.assign(engagement, patch);
  return engagement;
});
vi.mock('@/db/repositories/engagements/write', () => ({
  updateChecklistState: (...a: Parameters<typeof updateChecklistState>) => updateChecklistState(...a),
  updateEngagement: (...a: Parameters<typeof updateEngagement>) => updateEngagement(...a),
}));

const requestComplianceRegenerate = vi.fn(async () => ({ queued: true }));
vi.mock('@/lib/compliance/regenerate-event', () => ({
  requestComplianceRegenerate: (...a: unknown[]) => requestComplianceRegenerate(...(a as [])),
}));

const { getOnboarding, applyOnboardingStart, markOnboardingStep, markOnboardingLive } = await import(
  '@/db/repositories/engagement-onboarding'
);

const admin = { userId: 'u-admin', email: 'a@vcfo.local', name: 'Asha', role: 'admin' } as AuthContext;
const manager = { userId: 'u-mgr', email: 'm@vcfo.local', name: 'Mira', role: 'manager' } as AuthContext;
const lead = { userId: 'u-lead', email: 'l@vcfo.local', name: 'Lena', role: 'intern' } as AuthContext;
const otherLead = { userId: 'u-lead-2', email: 'o@vcfo.local', name: 'Omar', role: 'intern' } as AuthContext;
const client = { userId: 'u-client', email: 'c@vcfo.local', name: 'C', role: 'client' } as AuthContext;
const chatAdmin = { ...admin, chat: true } as AuthContext;

beforeEach(() => {
  onboardingRow = null;
  inserted.length = 0;
  updated.length = 0;
  Object.assign(engagement, { stage: 'Pre-Incorporation', incorporationDate: null, complianceStartOn: null, checklistState: {} });
  reachableFor = (ctx) => ctx.userId !== otherLead.userId;
  vi.clearAllMocks();
});

describe('getOnboarding', () => {
  it('is null for a client and for a lead who does not reach the project', async () => {
    expect(await getOnboarding(client, engagement.id as string)).toBeNull();
    expect(await getOnboarding(otherLead, engagement.id as string)).toBeNull();
  });

  it('tells a lead they may edit but not publish, and an admin both', async () => {
    const forLead = await getOnboarding(lead, engagement.id as string);
    expect(forLead).toMatchObject({ canEdit: true, canPublish: false, onboarding: null, startPoint: 'incorporation' });
    const forAdmin = await getOnboarding(admin, engagement.id as string);
    expect(forAdmin).toMatchObject({ canEdit: true, canPublish: true });
  });

  it('never lets a chat read copy edit', async () => {
    const state = await getOnboarding(chatAdmin, engagement.id as string);
    expect(state).toMatchObject({ canEdit: false, canPublish: false });
  });
});

describe('applyOnboardingStart', () => {
  it('needs the date of incorporation for a later start', async () => {
    await expect(applyOnboardingStart(admin, engagement.id as string, { startPoint: 'compliances' })).rejects.toThrow(
      'incorporation_date_required',
    );
  });

  it('moves the stage, sets the dates, starts onboarding and asks for the calendar', async () => {
    const state = await applyOnboardingStart(lead, engagement.id as string, {
      startPoint: 'compliances',
      incorporationDate: '2021-06-14',
      trackFrom: '2026-04-01',
      registrations: [{ kind: 'gst', number: '29AAICW1234A1Z5', date: '2021-08-02' }],
    });
    expect(updateEngagement).toHaveBeenCalledWith(lead, engagement.id, {
      stage: 'Operational Readiness',
      incorporationDate: '2021-06-14',
      complianceStartOn: '2026-04-01',
    });
    expect(inserted[0]).toMatchObject({ startPhase: 'compliances', status: 'in_progress' });
    expect(Object.keys(inserted[0].steps as object).sort()).toEqual(['registrations', 'start']);
    expect(requestComplianceRegenerate).toHaveBeenCalledWith(engagement.id);
    expect(state.onboarding?.startPhase).toBe('compliances');
  });

  it('refuses a client, a chat read copy and a lead who does not reach the project', async () => {
    const input = { startPoint: 'compliances' as const, incorporationDate: '2021-06-14' };
    await expect(applyOnboardingStart(client, engagement.id as string, input)).rejects.toThrow('not_permitted');
    await expect(applyOnboardingStart(chatAdmin, engagement.id as string, input)).rejects.toThrow('not_permitted');
    await expect(applyOnboardingStart(otherLead, engagement.id as string, input)).rejects.toThrow('not_found');
    expect(updateEngagement).not.toHaveBeenCalled();
  });
});

describe('steps and live', () => {
  it('marks a step once onboarding has started, and keeps the other steps', async () => {
    await expect(markOnboardingStep(lead, engagement.id as string, 'calendar', 'done')).rejects.toThrow('onboarding_not_started');
    onboardingRow = {
      engagementId: engagement.id,
      startPhase: 'compliances',
      status: 'in_progress',
      steps: { start: { status: 'done' } },
      createdAt: new Date('2026-12-01'),
      updatedAt: new Date('2026-12-01'),
      liveAt: null,
    };
    const state = await markOnboardingStep(lead, engagement.id as string, 'registrations', 'skipped', 'Nothing held');
    expect(state.onboarding?.steps.start?.status).toBe('done');
    expect(state.onboarding?.steps.registrations).toMatchObject({ status: 'skipped', note: 'Nothing held', by: 'Lena' });
  });

  it('sends Mark live through markOnboardingLive only', async () => {
    await expect(markOnboardingStep(admin, engagement.id as string, 'live', 'done')).rejects.toThrow('use_mark_live');
  });

  it('lets an admin or manager mark the project live, and not a lead', async () => {
    onboardingRow = {
      engagementId: engagement.id,
      startPhase: 'registrations',
      status: 'in_progress',
      steps: {},
      createdAt: new Date('2026-12-01'),
      updatedAt: new Date('2026-12-01'),
      liveAt: null,
    };
    await expect(markOnboardingLive(lead, engagement.id as string)).rejects.toThrow('not_permitted');
    const state = await markOnboardingLive(manager, engagement.id as string);
    expect(state.onboarding?.status).toBe('live');
    expect(state.onboarding?.liveAt).not.toBeNull();
    expect(state.onboarding?.steps.live?.status).toBe('done');
  });
});
