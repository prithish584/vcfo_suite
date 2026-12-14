import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';
import type { EvidenceFileView, EvidenceRunView, EvidenceState } from '@/db/repositories/compliance-evidence';

/**
 * `onboarding.readEvidence` (T1) and `onboarding.applyEvidence` (T2): two thin actions over the
 * onboarding evidence crawl's own repository functions. The read starts or reports the crawl and
 * names the filings; the card approves only the months asked for and starts the apply, for admins
 * and managers. The repositories and the job queue are replaced.
 */

const eng = { id: 'a0000000-0000-4000-8000-00000000000a', slug: 'webpt-india', companyName: 'WebPT India Private Limited' };
const RUN = 'c0000000-0000-4000-8000-00000000000c';

const getEvidenceState = vi.fn();
const startEvidenceCrawl = vi.fn();
const reviewEvidence = vi.fn();
const startEvidenceApply = vi.fn(async () => ({ id: RUN }));
const queueEvidenceRun = vi.fn(async () => 'inline' as const);
class EvidenceError extends Error {}

vi.mock('@/db/repositories/engagements', () => ({
  getEngagementById: async (_ctx: unknown, id: string) => (id === eng.id ? eng : null),
  checklistStateFromRow: () => ({}),
}));
vi.mock('@/db/repositories/compliance-evidence', () => ({
  EvidenceError,
  getEvidenceState: (...a: unknown[]) => getEvidenceState(...a),
  startEvidenceCrawl: (...a: unknown[]) => startEvidenceCrawl(...a),
  resumeEvidenceRun: vi.fn(),
  reviewEvidence: (...a: unknown[]) => reviewEvidence(...a),
  startEvidenceApply: (...a: unknown[]) => startEvidenceApply(...(a as [])),
}));
vi.mock('@/db/repositories/engagement-onboarding', () => ({ setEvidenceRoot: vi.fn(), getOnboarding: vi.fn() }));
vi.mock('@/db/repositories/audit-events', () => ({ recordAuditEvent: vi.fn() }));
vi.mock('@/jobs/compliance-evidence', () => ({ queueEvidenceRun: (...a: unknown[]) => queueEvidenceRun(...(a as [])) }));
vi.mock('@/lib/onboarding/evidence/sharepoint', () => ({ EvidenceSourceError: class extends Error {}, findProjectEvidenceRoot: vi.fn(), reconnectHref: () => '/x' }));

const { readEvidence, applyEvidence } = await import('./evidence');
const { actions } = await import('./index');

const admin: AuthContext = { userId: 'u-admin', email: 'a@x.test', name: 'Asha', role: 'admin' };
const lead: AuthContext = { userId: 'u-lead', email: 'l@x.test', name: 'Lena', role: 'intern', internId: 'i-lena' };
const NOW = new Date('2026-12-13T10:00:00Z');
const actx = (auth: AuthContext) => ({ auth, engagementId: eng.id, conversationId: 'c', runId: null, now: NOW, via: 'ask' as const });

function file(id: string, month: string, over: Partial<EvidenceFileView> = {}): EvidenceFileView {
  return {
    id,
    path: `${id}.pdf`,
    name: `${id}.pdf`,
    size: 1,
    kind: 'acknowledgement',
    family: 'gst',
    obligationId: 'gst-gstr-3b',
    obligationName: 'GSTR-3B',
    periodKey: `gst-gstr-3b|m|${month}`,
    periodLabel: month,
    instanceId: `i-${month}`,
    instanceStatus: 'pending',
    instanceFiledOn: null,
    facts: {},
    proposedFiledOn: `${month}-20`,
    outcome: 'proposed',
    message: null,
    excluded: false,
    webUrl: null,
    ...over,
  };
}

const view = (over: Partial<EvidenceRunView> = {}): EvidenceRunView => ({
  id: RUN,
  engagementId: eng.id,
  status: 'preview',
  phase: 'review',
  rootPath: 'WebPT/WebPT - VCFO/Statutory Payments & Filings',
  trackFrom: '2026-04-01',
  createdAt: '2026-12-13T09:00:00Z',
  createdByName: null,
  publishedAt: null,
  publishedByName: null,
  error: null,
  reconnect: false,
  canResume: false,
  crawl: null,
  reading: null,
  approval: null,
  apply: null,
  counts: {},
  files: [file('f-may', '2026-05'), file('f-jun', '2026-06'), file('f-oct', '2026-10'), file('f-dec', '2026-12'), file('f-left-out', '2026-07', { excluded: true })],
  ...over,
});

const state = (over: Partial<EvidenceState> = {}): EvidenceState => ({
  engagementId: eng.id,
  root: { driveId: 'd', itemId: 'root', path: null },
  trackFrom: '2026-04-01',
  canEdit: true,
  canPublish: true,
  runs: [{ id: RUN, status: 'preview', phase: 'review', createdAt: '2026-12-13T09:00:00Z' }],
  run: view(),
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  getEvidenceState.mockResolvedValue(state());
});

describe('registration', () => {
  it('registers both under onboarding, with the right tier and roles', () => {
    expect(actions.map((a) => a.name)).toEqual(expect.arrayContaining(['onboarding.readEvidence', 'onboarding.applyEvidence']));
    expect(readEvidence.tier).toBe('T1');
    expect(readEvidence.roles).toEqual(['super_admin', 'admin', 'manager', 'intern']);
    expect(applyEvidence.tier).toBe('T2');
    expect(applyEvidence.roles).toEqual(['super_admin', 'admin', 'manager']);
    expect(readEvidence.capability).toBeTruthy();
  });
});

describe('onboarding.readEvidence', () => {
  it('names every filing of the months asked and tells the agent how to make the card', async () => {
    const out = await readEvidence.execute(actx(admin), readEvidence.input.parse({ engagementId: eng.id, from: '2026-06', to: '2026-11' }));
    expect(out.ok).toBe(true);
    const summary = (out as { summary: string }).summary;
    expect(summary).toMatch(/^2 filings for WebPT India Private Limited, Jun 2026 to Nov 2026/);
    expect(summary).toContain('GSTR-3B, 2026-06, filed 20 Jun 2026');
    expect(summary).toContain(`do_onboarding_applyEvidence with runId ${RUN}`);
    expect((out as { href: string }).href).toBe('/app/admin/projects/webpt-india/onboarding');
  });

  it('starts the crawl when nothing is waiting for review', async () => {
    getEvidenceState.mockResolvedValue(state({ run: null, runs: [] }));
    startEvidenceCrawl.mockResolvedValue(view({ phase: 'listing', files: [] }));
    const out = await readEvidence.execute(actx(lead), readEvidence.input.parse({ engagementId: eng.id }));
    expect(startEvidenceCrawl).toHaveBeenCalledWith(lead, eng.id);
    expect(queueEvidenceRun).toHaveBeenCalledWith(RUN, undefined);
    expect((out as { summary: string }).summary).toMatch(/started reading the Statutory Payments & Filings folder/);
  });

  it('refuses a demo login before it reads SharePoint', async () => {
    const out = await readEvidence.execute(actx({ ...admin, demo: true }), readEvidence.input.parse({ engagementId: eng.id }));
    expect(out).toEqual({ ok: false, error: 'A demo login cannot read SharePoint.' });
    expect(getEvidenceState).not.toHaveBeenCalled();
  });
});

describe('onboarding.applyEvidence', () => {
  const input = { engagementId: eng.id, runId: RUN, from: '2026-06', to: '2026-11' };

  it('previews one T2 row for the months asked, and writes nothing', async () => {
    const draft = await applyEvidence.preview(actx(admin), applyEvidence.input.parse(input));
    expect(draft).toMatchObject({ tier: 'T2', title: 'Attach SharePoint proofs to filings', rows: [{ action: 'onboarding.applyEvidence', label: 'Filings · Jun 2026 to Nov 2026' }] });
    expect(draft!.rows[0]!.displayNew).toMatch(/^2 proofs for 2 filings of WebPT India Private Limited, Jun 2026 to Nov 2026\./);
    expect(draft!.rows[0]!.heldReason).toBeUndefined();
    expect(reviewEvidence).not.toHaveBeenCalled();
    expect(startEvidenceApply).not.toHaveBeenCalled();
  });

  it('holds the card when the person may not approve, or a newer read replaced the list', async () => {
    getEvidenceState.mockResolvedValue(state({ canPublish: false }));
    expect((await applyEvidence.recheck!(actx(lead), applyEvidence.input.parse(input), {})).heldReason).toBe('Held: a manager or admin approves the evidence list.');
    getEvidenceState.mockResolvedValue(state({ runs: [{ id: 'newer', status: 'preview', phase: 'listing', createdAt: '2026-12-13T09:30:00Z' }] }));
    expect((await applyEvidence.recheck!(actx(admin), applyEvidence.input.parse(input), {})).heldReason).toMatch(/newer read of the folder replaced this list/);
  });

  it('on accept, leaves out the files outside the months, approves and starts the apply', async () => {
    const out = await applyEvidence.execute(actx(admin), applyEvidence.input.parse(input));
    expect(reviewEvidence).toHaveBeenCalledWith(admin, eng.id, RUN, { exclude: ['f-may', 'f-dec'], approve: true });
    expect(startEvidenceApply).toHaveBeenCalledWith(admin, eng.id, RUN);
    expect(queueEvidenceRun).toHaveBeenCalledWith(RUN, undefined);
    expect(out).toMatchObject({ ok: true, summary: expect.stringMatching(/^Started attaching 2 proofs to 2 filings of WebPT India Private Limited, Jun 2026 to Nov 2026/) });
  });

  it("gives the repository's refusal as it is", async () => {
    startEvidenceApply.mockRejectedValueOnce(new EvidenceError('This list is being applied now.'));
    expect(await applyEvidence.execute(actx(admin), applyEvidence.input.parse(input))).toEqual({ ok: false, error: 'This list is being applied now.' });
  });
});
