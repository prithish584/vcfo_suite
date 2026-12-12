import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

/**
 * The evidence apply with the database faked and the filing repositories mocked: what one filing's
 * files become (filed date set, attached, conflict, too large, skipped, unmapped, error), the rule
 * that an existing filed date is never overwritten, the 15 MB limit, and who may approve and
 * apply. Nothing reaches a database or SharePoint.
 */

const fake = vi.hoisted(() => {
  type Op = { kind: 'select' | 'insert' | 'update' | 'delete'; table?: unknown; values?: unknown; set?: unknown };
  const state = {
    ops: [] as Op[],
    select: (_op: Op): unknown[] => [],
  };
  const query = (kind: Op['kind'], table?: unknown) => {
    const op: Op = { kind, table };
    state.ops.push(op);
    const q: Record<string, unknown> = {
      from: (t: unknown) => ((op.table = t), q),
      innerJoin: () => q,
      leftJoin: () => q,
      where: () => q,
      orderBy: () => q,
      limit: () => q,
      values: (v: unknown) => ((op.values = v), q),
      set: (v: unknown) => ((op.set = v), q),
      onConflictDoUpdate: () => q,
      onConflictDoNothing: () => q,
      returning: () => q,
      then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
        Promise.resolve()
          .then(() => (kind === 'select' ? state.select(op) : []))
          .then(resolve, reject),
    };
    return q;
  };
  const db: Record<string, unknown> = {
    select: () => query('select'),
    selectDistinct: () => query('select'),
    insert: (t: unknown) => query('insert', t),
    update: (t: unknown) => query('update', t),
    delete: (t: unknown) => query('delete', t),
    transaction: async (fn: (tx: unknown) => unknown) => fn(db),
  };
  return { state, db };
});

vi.mock('@/db/client', () => ({ db: fake.db }));
vi.mock('@/db/repositories/filing-status', () => {
  class FilingStatusError extends Error {
    constructor(
      message: string,
      readonly status: 400 | 403 | 404 | 409,
    ) {
      super(message);
    }
  }
  return { FilingStatusError, markFilingFiled: vi.fn() };
});
vi.mock('@/db/repositories/client-compliances', () => ({ addFilingProof: vi.fn(), upsertFilingDetails: vi.fn() }));
vi.mock('@/db/repositories/compliance', () => ({ systemGenerateComplianceInstances: vi.fn() }));
vi.mock('@/db/repositories/engagement-onboarding', () => ({ markOnboardingStep: vi.fn() }));
vi.mock('@/db/repositories/engagements/read', () => ({ getEngagementById: vi.fn() }));
vi.mock('@/db/repositories/audit-events', () => ({ recordAuditEvent: vi.fn() }));
vi.mock('@/db/repositories/actor-context', () => ({ systemActorContext: vi.fn() }));
vi.mock('@/lib/onboarding/evidence/crawl', () => ({ crawlEvidence: vi.fn() }));

const filing = await import('@/db/repositories/filing-status');
const proofs = await import('@/db/repositories/client-compliances');
const { getEngagementById } = await import('@/db/repositories/engagements/read');
const { EVIDENCE_COPY_LIMIT_BYTES } = await import('@/lib/onboarding/evidence/apply');
const repo = await import('./compliance-evidence');
const { applyEvidenceGroup, reviewEvidence, startEvidenceApply, EvidenceError } = repo;
type EvidenceApplyFile = import('./compliance-evidence').EvidenceApplyFile;
type EvidenceInstance = import('./compliance-evidence').EvidenceInstance;
type EvidenceApplyIo = import('./compliance-evidence').EvidenceApplyIo;

const markFilingFiled = vi.mocked(filing.markFilingFiled);
const FilingStatusError = filing.FilingStatusError;
const addFilingProof = vi.mocked(proofs.addFilingProof);
const upsertFilingDetails = vi.mocked(proofs.upsertFilingDetails);

const ENG_ID = '11111111-1111-4111-8111-111111111111';
const RUN_ID = '22222222-2222-4222-8222-222222222222';
const manager: AuthContext = { userId: '33333333-3333-4333-8333-333333333333', email: 'm@x.test', name: 'Manager', role: 'manager' };
const lead: AuthContext = { userId: '44444444-4444-4444-8444-444444444444', email: 'l@x.test', name: 'Lead', role: 'intern', internId: 'i-1' };
const TODAY = '2026-12-09';
const MB = 1024 * 1024;

const openFiling = (over: Partial<EvidenceInstance> = {}): EvidenceInstance => ({
  id: 'inst-1',
  status: 'pending',
  filedOn: null,
  periodStart: '2026-04-01',
  dueDate: '2026-05-07',
  periodLabel: 'April 2026',
  ...over,
});

const challan = (over: Partial<EvidenceApplyFile> = {}): EvidenceApplyFile => ({
  id: 'file-challan',
  name: 'Challan 281.pdf',
  kind: 'challan',
  facts: {
    challanCin: { bsrCode: '0001234', depositDate: '2026-05-07', serial: '00001', cin: '00012340705202600001' },
    depositDate: '2026-05-07',
    amount: '1000.00',
  },
  path: 'TDS & TCS/5. FY 2026-27/1.April/Challan 281.pdf',
  size: 200_000,
  driveId: 'drive-1',
  itemId: 'item-challan',
  cTag: 'ctag-1',
  webUrl: 'https://x.sharepoint.com/sites/f/Clients/Webpt/TDS/Challan%20281.pdf',
  excluded: false,
  copy: true,
  ...over,
});

const ack = (over: Partial<EvidenceApplyFile> = {}): EvidenceApplyFile => ({
  ...challan(),
  id: 'file-ack',
  name: 'GSTR-3B acknowledgement.pdf',
  kind: 'acknowledgement',
  facts: { arn: 'AA360526000123X', filedDate: '2026-05-20' },
  itemId: 'item-ack',
  ...over,
});

const io = (over: Partial<EvidenceApplyIo> = {}): EvidenceApplyIo => ({
  download: vi.fn(async () => new Uint8Array([37, 80, 68, 70])),
  existing: null,
  today: TODAY,
  ...over,
});

const statusError = (status: number) => Object.assign(new Error(`Graph said ${status}`), { status });

beforeEach(() => {
  vi.clearAllMocks();
  fake.state.ops = [];
  fake.state.select = () => [];
  addFilingProof.mockImplementation(async (_ctx, instanceId) => ({ id: `proof-${instanceId}` }) as never);
  upsertFilingDetails.mockResolvedValue(undefined as never);
  markFilingFiled.mockResolvedValue(undefined as never);
});

describe('applyEvidenceGroup', () => {
  it('copies a challan with its SharePoint source, saves the CIN and amount, and marks an open filing filed', async () => {
    const results = await applyEvidenceGroup(manager, { obligationId: 'it-tds-payment', instance: openFiling(), files: [challan()] }, io());

    expect(addFilingProof).toHaveBeenCalledTimes(1);
    const [ctx, instanceId, file, kind, origin] = addFilingProof.mock.calls[0];
    expect(ctx).toBe(manager);
    expect(instanceId).toBe('inst-1');
    expect(file).toMatchObject({ name: 'Challan 281.pdf', type: 'application/pdf' });
    expect(kind).toBe('challan');
    expect(origin).toEqual({
      source: 'sharepoint',
      sharepointDriveId: 'drive-1',
      sharepointItemId: 'item-challan',
      sharepointWebUrl: 'https://x.sharepoint.com/sites/f/Clients/Webpt/TDS/Challan%20281.pdf',
      sourceCTag: 'ctag-1',
    });
    expect(upsertFilingDetails).toHaveBeenCalledWith(manager, 'inst-1', { acknowledgementNo: '00012340705202600001', amountPaid: '1000.00' });
    expect(markFilingFiled).toHaveBeenCalledWith(manager, 'inst-1', { filedOn: '2026-05-07', note: 'From SharePoint evidence: Challan 281.pdf', source: 'import' });

    const result = results.get('file-challan');
    expect(result?.outcome).toBe('filed_date_set');
    expect(result?.instanceId).toBe('inst-1');
    expect(result?.message).toMatch(/Marked filed on 7 May 2026/);
  });

  it('never overwrites a filing already filed on another date: conflict, with the proof still attached', async () => {
    const results = await applyEvidenceGroup(
      manager,
      { obligationId: 'it-tds-payment', instance: openFiling({ status: 'filed', filedOn: '2026-05-06' }), files: [challan()] },
      io(),
    );
    expect(markFilingFiled).not.toHaveBeenCalled();
    expect(addFilingProof).toHaveBeenCalledTimes(1);
    const result = results.get('file-challan');
    expect(result?.outcome).toBe('conflict');
    expect(result?.message).toMatch(/filed on 6 May 2026, but the file says 7 May 2026\. The date was not changed\./);
  });

  it('only attaches when the filing is already filed on the same date', async () => {
    const results = await applyEvidenceGroup(
      manager,
      { obligationId: 'it-tds-payment', instance: openFiling({ status: 'filed', filedOn: '2026-05-07' }), files: [challan()] },
      io(),
    );
    expect(markFilingFiled).not.toHaveBeenCalled();
    expect(results.get('file-challan')?.outcome).toBe('attached');
  });

  it('reads the date again when another person filed it first, and keeps their date', async () => {
    markFilingFiled.mockRejectedValueOnce(new FilingStatusError('Already filed', 409));
    const readFiledOn = vi.fn(async () => '2026-05-05');
    const results = await applyEvidenceGroup(manager, { obligationId: 'it-tds-payment', instance: openFiling(), files: [challan()] }, io({ readFiledOn }));
    expect(markFilingFiled).toHaveBeenCalledTimes(1);
    expect(readFiledOn).toHaveBeenCalledWith('inst-1');
    expect(results.get('file-challan')?.outcome).toBe('conflict');
  });

  it('keeps a filing refusal other than 409 on the file as attached, without a date', async () => {
    markFilingFiled.mockRejectedValueOnce(new FilingStatusError('The filed date is before the period', 400));
    const results = await applyEvidenceGroup(manager, { obligationId: 'it-tds-payment', instance: openFiling(), files: [challan()] }, io());
    const result = results.get('file-challan');
    expect(result?.outcome).toBe('attached');
    expect(result?.message).toMatch(/was not used: The filed date is before the period/);
  });

  it('does not copy the same SharePoint file twice', async () => {
    addFilingProof.mockResolvedValueOnce({ id: 'proof-old', existing: true } as never);
    const results = await applyEvidenceGroup(
      manager,
      { obligationId: 'it-tds-payment', instance: openFiling({ status: 'filed', filedOn: '2026-05-07' }), files: [challan()] },
      io(),
    );
    expect(results.get('file-challan')?.message).toMatch(/^Already attached\./);
  });

  it('never downloads a file over 15 MB, and lists a download refused for size as too large', async () => {
    const download = vi.fn(async (itemId: string) => {
      if (itemId === 'item-ack') throw statusError(413);
      return new Uint8Array([1]);
    });
    const results = await applyEvidenceGroup(
      manager,
      {
        obligationId: 'gst-gstr-3b',
        instance: openFiling(),
        files: [challan({ size: EVIDENCE_COPY_LIMIT_BYTES + 1 }), ack({ size: 3 * MB })],
      },
      io({ download }),
    );
    expect(download).toHaveBeenCalledTimes(1);
    expect(download).toHaveBeenCalledWith('item-ack', 15 * MB);
    expect(results.get('file-challan')).toMatchObject({ outcome: 'too_large' });
    expect(results.get('file-challan')?.message).toMatch(/over the 15 MB limit/);
    expect(results.get('file-ack')).toMatchObject({ outcome: 'too_large' });
    expect(addFilingProof).not.toHaveBeenCalled();
    expect(markFilingFiled).not.toHaveBeenCalled();
  });

  it('copies a file of exactly 15 MB', async () => {
    const results = await applyEvidenceGroup(
      manager,
      { obligationId: 'it-tds-payment', instance: openFiling(), files: [challan({ size: EVIDENCE_COPY_LIMIT_BYTES })] },
      io(),
    );
    expect(addFilingProof).toHaveBeenCalledTimes(1);
    expect(results.get('file-challan')?.outcome).toBe('filed_date_set');
  });

  it('skips files left out at the review and workings, and leaves a file with no filing unmapped', async () => {
    const left = await applyEvidenceGroup(
      manager,
      {
        obligationId: 'it-tds-payment',
        instance: openFiling(),
        files: [challan({ excluded: true }), challan({ id: 'file-working', kind: 'working', copy: false, name: 'Workings.xlsx' })],
      },
      io(),
    );
    expect(left.get('file-challan')?.outcome).toBe('skipped');
    expect(left.get('file-working')?.outcome).toBe('skipped');

    const none = await applyEvidenceGroup(manager, { obligationId: 'it-tds-payment', instance: null, files: [challan()] }, io());
    expect(none.get('file-challan')?.outcome).toBe('unmapped');
    expect(addFilingProof).not.toHaveBeenCalled();
    expect(markFilingFiled).not.toHaveBeenCalled();
  });

  it('leaves a return open when only its payment challan is found', async () => {
    const results = await applyEvidenceGroup(manager, { obligationId: 'gst-gstr-3b', instance: openFiling(), files: [challan()] }, io());
    expect(markFilingFiled).not.toHaveBeenCalled();
    const result = results.get('file-challan');
    expect(result?.outcome).toBe('attached');
    expect(result?.message).toMatch(/stays open/);
  });

  it('marks a return filed on its acknowledgement date and saves the ARN', async () => {
    const results = await applyEvidenceGroup(manager, { obligationId: 'gst-gstr-3b', instance: openFiling(), files: [challan(), ack()] }, io());
    expect(markFilingFiled).toHaveBeenCalledWith(manager, 'inst-1', { filedOn: '2026-05-20', note: 'From SharePoint evidence: GSTR-3B acknowledgement.pdf', source: 'import' });
    expect(upsertFilingDetails).toHaveBeenCalledWith(manager, 'inst-1', expect.objectContaining({ acknowledgementNo: 'AA360526000123X' }));
    expect(results.get('file-ack')?.outcome).toBe('filed_date_set');
    expect(results.get('file-challan')?.outcome).toBe('attached');
  });

  it('never overwrites a reference or amount already in the filing details', async () => {
    await applyEvidenceGroup(
      manager,
      { obligationId: 'it-tds-payment', instance: openFiling(), files: [challan()] },
      io({ existing: { acknowledgementNo: 'TYPED-BY-HAND', amountPaid: '999.00' } }),
    );
    expect(upsertFilingDetails).not.toHaveBeenCalled();
    expect(markFilingFiled).toHaveBeenCalledTimes(1);
  });

  it('marks a file gone from SharePoint as an error, and stops the run on any other Graph failure', async () => {
    const gone = await applyEvidenceGroup(
      manager,
      { obligationId: 'it-tds-payment', instance: openFiling(), files: [challan()] },
      io({ download: vi.fn(async () => Promise.reject(statusError(404))) }),
    );
    expect(gone.get('file-challan')?.outcome).toBe('error');
    expect(markFilingFiled).not.toHaveBeenCalled();

    await expect(
      applyEvidenceGroup(manager, { obligationId: 'it-tds-payment', instance: openFiling(), files: [challan()] }, io({ download: vi.fn(async () => Promise.reject(statusError(401))) })),
    ).rejects.toThrow(/Graph said 401/);
  });

  it('records a refused attach as that file\'s error and does not mark the filing filed', async () => {
    addFilingProof.mockRejectedValueOnce(new Error('Storage is not configured'));
    const results = await applyEvidenceGroup(manager, { obligationId: 'it-tds-payment', instance: openFiling(), files: [challan()] }, io());
    expect(results.get('file-challan')).toMatchObject({ outcome: 'error', message: 'Not attached: Storage is not configured' });
    expect(markFilingFiled).not.toHaveBeenCalled();
  });
});

describe('who may approve and apply', () => {
  it('refuses a project lead before reading anything', async () => {
    await expect(reviewEvidence(lead, ENG_ID, RUN_ID, { approve: true })).rejects.toBeInstanceOf(EvidenceError);
    await expect(startEvidenceApply(lead, ENG_ID, RUN_ID)).rejects.toMatchObject({ status: 403 });
    expect(getEngagementById).not.toHaveBeenCalled();
    expect(fake.state.ops.filter((op) => op.kind !== 'select')).toEqual([]);
  });

  it('refuses a manager who cannot reach the project', async () => {
    vi.mocked(getEngagementById).mockResolvedValueOnce(null as never);
    await expect(startEvidenceApply(manager, ENG_ID, RUN_ID)).rejects.toMatchObject({ status: 404 });
    expect(fake.state.ops.filter((op) => op.kind !== 'select')).toEqual([]);
  });
});

describe('marking the rest filed on their due date', () => {
  const rows = [
    { id: 'no-proof', obligationId: 'gst-gstr-3b', dueDate: '2026-05-20', periodStart: '2026-04-01', periodLabel: 'Apr 2026', evidenceUrl: null },
    { id: 'with-proof', obligationId: 'gst-gstr-1', dueDate: '2026-05-11', periodStart: '2026-04-01', periodLabel: 'Apr 2026', evidenceUrl: null },
  ];

  beforeEach(() => {
    vi.mocked(getEngagementById).mockResolvedValue({ id: ENG_ID } as never);
    let call = 0;
    fake.state.select = () => (call++ === 0 ? rows : [{ instanceId: 'with-proof' }]);
  });

  it('marks only the filings with no proof by default', async () => {
    const res = await repo.markRestFiledOnDueDate(manager, ENG_ID, { from: '2026-04', to: '2026-05' });
    expect(res.items.map((i) => i.instanceId)).toEqual(['no-proof']);
    expect(markFilingFiled).toHaveBeenCalledTimes(1);
    expect(markFilingFiled).toHaveBeenCalledWith(manager, 'no-proof', { filedOn: '2026-05-20', note: repo.ASSUMED_FILED_NOTE, source: 'import' });
  });

  it('with includeWithProof also marks a filing whose proof showed no filed date, with its own note', async () => {
    const res = await repo.markRestFiledOnDueDate(manager, ENG_ID, { from: '2026-04', to: '2026-05', includeWithProof: true });
    expect(res.items.map((i) => [i.instanceId, i.withProof])).toEqual([
      ['no-proof', false],
      ['with-proof', true],
    ]);
    expect(markFilingFiled).toHaveBeenCalledWith(manager, 'with-proof', { filedOn: '2026-05-11', note: repo.PROOF_NO_DATE_NOTE, source: 'import' });
  });

  it('lists without marking on a dry run', async () => {
    const res = await repo.markRestFiledOnDueDate(manager, ENG_ID, { from: '2026-04', to: '2026-05', includeWithProof: true, dryRun: true });
    expect(res.items).toHaveLength(2);
    expect(markFilingFiled).not.toHaveBeenCalled();
  });
});
