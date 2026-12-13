import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';
import type { EvidenceFileView, EvidenceRunView, EvidenceState } from '@/db/repositories/compliance-evidence';

/**
 * "For WebPT India, fill the compliance filings from June to November 2026 from the Statutory
 * Payments & Filings folder": the request runs the onboarding evidence crawl for that client, and
 * once the folder is read it answers with the filings for those months and a review card. The
 * repositories, the job queue and SharePoint are replaced; the evidence rules are the real ones.
 */

const webpt = { id: 'a0000000-0000-4000-8000-00000000000a', slug: 'webpt-india', companyName: 'WebPT India Private Limited', deletedAt: null };
const acme = { id: 'b0000000-0000-4000-8000-00000000000b', slug: 'acme', companyName: 'Acme Robotics Private Limited', deletedAt: null };
const RUN = 'c0000000-0000-4000-8000-00000000000c';

const getEvidenceState = vi.fn();
const startEvidenceCrawl = vi.fn();
const resumeEvidenceRun = vi.fn();
const reviewEvidence = vi.fn();
const startEvidenceApply = vi.fn();
const queueEvidenceRun = vi.fn(async () => 'inline' as const);
const findProjectEvidenceRoot = vi.fn();
const setEvidenceRoot = vi.fn(async () => ({ engagementId: webpt.id }));
const saveRequestCard = vi.fn(async () => 'd0000000-0000-4000-8000-00000000000d');
const recordAuditEvent = vi.fn();

class EvidenceError extends Error {}
class EvidenceSourceError extends Error {
  constructor(
    message: string,
    readonly status = 400,
    readonly reconnect = false,
  ) {
    super(message);
  }
}

vi.mock('@/db/repositories/engagements', () => ({
  listEngagements: async () => [webpt, acme],
  getEngagementById: async (_ctx: unknown, id: string) => [webpt, acme].find((e) => e.id === id) ?? null,
  checklistStateFromRow: () => ({}),
}));
vi.mock('@/db/repositories/compliance-evidence', () => ({
  EvidenceError,
  getEvidenceState: (...a: unknown[]) => getEvidenceState(...a),
  startEvidenceCrawl: (...a: unknown[]) => startEvidenceCrawl(...a),
  resumeEvidenceRun: (...a: unknown[]) => resumeEvidenceRun(...a),
  reviewEvidence: (...a: unknown[]) => reviewEvidence(...a),
  startEvidenceApply: (...a: unknown[]) => startEvidenceApply(...a),
}));
vi.mock('@/db/repositories/engagement-onboarding', () => ({ setEvidenceRoot: (...a: unknown[]) => setEvidenceRoot(...(a as [])) }));
vi.mock('@/db/repositories/audit-events', () => ({ recordAuditEvent: (...a: unknown[]) => recordAuditEvent(...a) }));
vi.mock('@/jobs/compliance-evidence', () => ({ queueEvidenceRun: (...a: unknown[]) => queueEvidenceRun(...(a as [])) }));
vi.mock('@/lib/onboarding/evidence/sharepoint', () => ({
  EvidenceSourceError,
  findProjectEvidenceRoot: (...a: unknown[]) => findProjectEvidenceRoot(...a),
  reconnectHref: () => '/app/admin/settings/connections',
}));
vi.mock('@/lib/ask/do/save-card', () => ({ saveRequestCard: (...a: unknown[]) => saveRequestCard(...(a as [])) }));

const { evidenceWorkAnswer } = await import('./answer');
const { evidenceIntent } = await import('./intent');

const admin: AuthContext = { userId: 'u-admin', email: 'a@x.test', name: 'Asha', role: 'admin' };
const lead: AuthContext = { userId: 'u-lead', email: 'l@x.test', name: 'Lena', role: 'intern', internId: 'i-lena' };
const NOW = new Date('2026-12-13T10:00:00Z');
const PRODUCTION = 'For WebPT India, fill the compliance filings from June to November 2026 from the Statutory Payments & Filings folder.';

function file(id: string, month: string, over: Partial<EvidenceFileView> = {}): EvidenceFileView {
  return {
    id,
    path: `GST/GSTR 3B/${id}.pdf`,
    name: `${id}.pdf`,
    size: 1000,
    kind: 'acknowledgement',
    family: 'gst',
    obligationId: 'gst-gstr-3b',
    obligationName: 'GSTR-3B',
    periodKey: `gst-gstr-3b|m|${month}`,
    periodLabel: month,
    instanceId: `i-${month}`,
    instanceStatus: 'pending',
    instanceFiledOn: null,
    facts: { arn: `AA07${month.replace('-', '')}0001` },
    proposedFiledOn: `${month}-20`,
    outcome: 'proposed',
    message: null,
    excluded: false,
    webUrl: null,
    ...over,
  };
}

function run(over: Partial<EvidenceRunView> = {}): EvidenceRunView {
  return {
    id: RUN,
    engagementId: webpt.id,
    status: 'preview',
    phase: 'review',
    rootPath: 'WebPT/WebPT - VCFO/Statutory Payments & Filings',
    trackFrom: '2026-04-01',
    createdAt: '2026-12-13T08:00:00Z',
    createdByName: 'Asha',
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
    files: [file('f-may', '2026-05'), file('f-jun', '2026-06'), file('f-nov', '2026-11'), file('f-dec', '2026-12')],
    ...over,
  };
}

function state(over: Partial<EvidenceState> = {}): EvidenceState {
  const r = over.run === undefined ? run() : over.run;
  return {
    engagementId: webpt.id,
    root: { driveId: 'd', itemId: 'root', path: 'WebPT/WebPT - VCFO/Statutory Payments & Filings' },
    trackFrom: '2026-04-01',
    canEdit: true,
    canPublish: true,
    runs: r ? [{ id: r.id, status: r.status, phase: r.phase, createdAt: r.createdAt }] : [],
    run: r,
    ...over,
  };
}

const ask = (ctx: AuthContext, message = PRODUCTION) =>
  evidenceWorkAnswer(ctx, { message, range: evidenceIntent(message, NOW)!, conversationId: 'e0000000-0000-4000-8000-00000000000e', now: NOW });

beforeEach(() => {
  vi.clearAllMocks();
  getEvidenceState.mockResolvedValue(state());
});

describe('evidenceWorkAnswer', () => {
  it('starts the existing crawl for the client named when no list is waiting, and writes no filing', async () => {
    getEvidenceState.mockResolvedValue(state({ run: null }));
    startEvidenceCrawl.mockResolvedValue(run({ phase: 'listing', files: [] }));
    const answer = await ask(admin);
    expect(startEvidenceCrawl).toHaveBeenCalledWith(admin, webpt.id);
    expect(queueEvidenceRun).toHaveBeenCalledWith(RUN, undefined);
    expect(answer.line).toMatch(/started reading the Statutory Payments & Filings folder .* for Jun 2026 to Nov 2026/);
    expect(answer.changesetId).toBeUndefined();
    expect(startEvidenceApply).not.toHaveBeenCalled();
    expect(reviewEvidence).not.toHaveBeenCalled();
  });

  it('gives a crawled list as a table of the filings in the months asked, with a review card', async () => {
    const answer = await ask(admin);
    expect(startEvidenceCrawl).not.toHaveBeenCalled();
    expect(answer.line).toMatch(/I matched 2 filings for WebPT India Private Limited, Jun 2026 to Nov 2026/);
    expect(answer.changesetId).toBe('d0000000-0000-4000-8000-00000000000d');
    const table = answer.blocks?.[0];
    expect(table).toMatchObject({ type: 'table', title: 'Filings, Jun 2026 to Nov 2026 (2)' });
    expect((table as { rows: string[][] }).rows.map((r) => r[1])).toEqual(['2026-06', '2026-11']);
    // The card is the applyEvidence action for this run and these months only.
    const draft = (saveRequestCard.mock.calls[0] as unknown[])[1] as { tier: string; rows: Array<{ action: string; target: Record<string, unknown>; heldReason?: string }> };
    expect(draft.tier).toBe('T2');
    expect(draft.rows[0]).toMatchObject({ action: 'onboarding.applyEvidence', target: { engagementId: webpt.id, runId: RUN, from: '2026-06', to: '2026-11' } });
    expect(draft.rows[0]!.heldReason).toBeUndefined();
    expect(startEvidenceApply).not.toHaveBeenCalled();
  });

  it('never places the request itself as a value', async () => {
    const answer = await ask(admin);
    expect(answer.unplaced).toBeUndefined();
    expect(answer.line).not.toMatch(/could not place|nothing to save/i);
    expect(JSON.stringify(answer.blocks)).not.toContain('fill the compliance filings');
  });

  it('lists the filings for a project lead without a card: a manager or admin approves', async () => {
    getEvidenceState.mockResolvedValue(state({ canPublish: false }));
    const answer = await ask(lead);
    expect(answer.changesetId).toBeUndefined();
    expect(saveRequestCard).not.toHaveBeenCalled();
    expect(answer.line).toMatch(/A manager or admin approves the list on the onboarding page/);
    expect(answer.blocks?.[0]).toMatchObject({ type: 'table' });
  });

  it('reports a crawl that is still reading instead of starting another', async () => {
    getEvidenceState.mockResolvedValue(state({ run: run({ phase: 'reading', reading: { done: 12, total: 40 } }) }));
    const answer = await ask(admin);
    expect(answer.line).toBe('Reading the proofs: 12 of 40 files read.');
    expect(startEvidenceCrawl).not.toHaveBeenCalled();
  });

  it('finds and keeps the evidence folder first when the project has none', async () => {
    getEvidenceState.mockResolvedValueOnce(state({ root: null, run: null })).mockResolvedValue(state({ run: null }));
    findProjectEvidenceRoot.mockResolvedValue({ kind: 'found', root: { driveId: 'd', itemId: 'root', name: 'Statutory Payments & Filings', path: 'WebPT/WebPT - VCFO/Statutory Payments & Filings', webUrl: null } });
    startEvidenceCrawl.mockResolvedValue(run({ phase: 'listing', files: [] }));
    await ask(admin);
    expect(setEvidenceRoot).toHaveBeenCalledWith(admin, webpt.id, { driveId: 'd', itemId: 'root', path: 'WebPT/WebPT - VCFO/Statutory Payments & Filings' });
    expect(startEvidenceCrawl).toHaveBeenCalled();
  });

  it('says why when the folder cannot be found, and reads nothing', async () => {
    getEvidenceState.mockResolvedValue(state({ root: null, run: null }));
    findProjectEvidenceRoot.mockResolvedValue({ kind: 'not_found', note: 'No "Statutory Payments & Filings" folder was found in WebPT. Pick the evidence folder by hand.' });
    const answer = await ask(admin);
    expect(answer.line).toMatch(/No "Statutory Payments & Filings" folder was found/);
    expect(startEvidenceCrawl).not.toHaveBeenCalled();
  });

  it('refuses a client it cannot find, without reading anything', async () => {
    const answer = await ask(admin, 'For Zeta Industries, fill the compliance filings from June to November 2026 from the Statutory Payments & Filings folder.');
    expect(answer.line).toMatch(/cannot find Zeta Industries among your projects/);
    expect(getEvidenceState).not.toHaveBeenCalled();
  });
});
