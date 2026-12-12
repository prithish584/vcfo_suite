import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';
import { complianceImportRows, complianceImports, complianceInstanceDetails, complianceInstances, complianceImportAliases } from '@/db/schema';
import { periodKeyForInstance } from '@/lib/compliance/period-key';
import { ACTIVITY } from '@/lib/onboarding/tracker/aliases';
import { buildTrackerWorkbook, d } from '@/lib/onboarding/tracker/test-workbook';

/**
 * The tracker import repository with the database faked and the filing repositories mocked:
 * publish outcomes (filed, already filed, conflict, invalid date), the details read from Remarks,
 * one publish step end to end, who may publish, and firm aliases read before the default rules.
 * Nothing reaches a database.
 */

const fake = vi.hoisted(() => {
  type Op = { kind: 'select' | 'insert' | 'update' | 'delete'; table?: unknown; values?: unknown; set?: unknown; grouped?: boolean };
  const state = {
    ops: [] as Op[],
    select: (_op: Op): unknown[] => [],
    returning: (op: Op): unknown[] => [{ id: 'returned', ...(op.values as object), ...(op.set as object) }],
  };
  const query = (kind: Op['kind'], table?: unknown) => {
    const op: Op = { kind, table };
    state.ops.push(op);
    let returning = false;
    const q: Record<string, unknown> = {
      from: (t: unknown) => ((op.table = t), q),
      where: () => q,
      orderBy: () => q,
      limit: () => q,
      groupBy: () => ((op.grouped = true), q),
      values: (v: unknown) => ((op.values = v), q),
      set: (v: unknown) => ((op.set = v), q),
      onConflictDoUpdate: () => q,
      returning: () => ((returning = true), q),
      then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
        Promise.resolve()
          .then(() => (kind === 'select' ? state.select(op) : returning ? state.returning(op) : []))
          .then(resolve, reject),
    };
    return q;
  };
  const db: Record<string, unknown> = {
    select: () => query('select'),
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
vi.mock('@/db/repositories/client-compliances', () => ({ upsertFilingDetails: vi.fn() }));
vi.mock('@/db/repositories/compliance', () => ({ systemGenerateComplianceInstances: vi.fn() }));
vi.mock('@/db/repositories/engagement-obligations', () => ({ upsertEngagementObligations: vi.fn() }));
vi.mock('@/db/repositories/engagement-onboarding', () => ({ markOnboardingStep: vi.fn() }));
vi.mock('@/db/repositories/engagements/read', () => ({ getEngagementById: vi.fn() }));
vi.mock('@/db/repositories/audit-events', () => ({ recordAuditEvent: vi.fn() }));
vi.mock('@/db/repositories/actor-context', () => ({ systemActorContext: vi.fn() }));

const filing = await import('@/db/repositories/filing-status');
const { upsertFilingDetails } = await import('@/db/repositories/client-compliances');
const { systemGenerateComplianceInstances } = await import('@/db/repositories/compliance');
const { markOnboardingStep } = await import('@/db/repositories/engagement-onboarding');
const { getEngagementById } = await import('@/db/repositories/engagements/read');
const { systemActorContext } = await import('@/db/repositories/actor-context');
const repo = await import('./compliance-imports');
const { aliasRecordOf, createTrackerImport, detailsFromRemarks, publishImportRow, startTrackerPublish, saveImportAlias, systemPublishTrackerChunk, TrackerImportError } = repo;
const { createAliasLookup } = await import('@/lib/onboarding/tracker/aliases');

const markFilingFiled = vi.mocked(filing.markFilingFiled);
const FilingStatusError = filing.FilingStatusError;

const ENG_ID = '11111111-1111-4111-8111-111111111111';
const IMPORT_ID = '22222222-2222-4222-8222-222222222222';
const manager: AuthContext = { userId: '33333333-3333-4333-8333-333333333333', email: 'm@x.test', name: 'Manager', role: 'manager' };
const lead: AuthContext = { userId: '44444444-4444-4444-8444-444444444444', email: 'l@x.test', name: 'Lead', role: 'intern', internId: 'i-1' };

const row = (over: Partial<{ sheet: string; rowNumber: number; filedOn: string; remarks: string | null }> = {}) => ({
  sheet: "Apr'26",
  rowNumber: 7,
  filedOn: '2026-05-10',
  remarks: null,
  ...over,
});
const open = { id: 'inst-1', status: 'pending', filedOn: null } as const;

beforeEach(() => {
  vi.clearAllMocks();
  fake.state.ops = [];
  fake.state.select = () => [];
  fake.state.returning = (op) => [{ id: 'returned', ...(op.values as object), ...(op.set as object) }];
});

describe('publishImportRow', () => {
  it('marks an open filing filed on the tracker date, as the actor, with the file and row in the note', async () => {
    markFilingFiled.mockResolvedValue(undefined as never);
    const result = await publishImportRow(manager, row(), open, { fileName: 'Nimbus Tracker.xlsx' });
    expect(result).toMatchObject({ outcome: 'filed', instanceId: 'inst-1' });
    expect(markFilingFiled).toHaveBeenCalledWith(manager, 'inst-1', { filedOn: '2026-05-10', note: "Imported from Nimbus Tracker.xlsx · Apr'26 row 7", source: 'import' });
    expect(upsertFilingDetails).not.toHaveBeenCalled();
  });

  it('calls a 409 on the same date already filed, and never overwrites', async () => {
    markFilingFiled.mockRejectedValue(new FilingStatusError('Already filed', 409));
    const result = await publishImportRow(manager, row(), { id: 'inst-1', status: 'filed', filedOn: '2026-05-10' }, { fileName: 'T.xlsx' });
    expect(result.outcome).toBe('already_filed');
    expect(result.message).toContain('Already filed in the app');
  });

  it('reads the filed date again when the calendar read showed the filing open', async () => {
    markFilingFiled.mockRejectedValue(new FilingStatusError('Already filed', 409));
    const readFiledOn = vi.fn().mockResolvedValue('2026-05-10');
    const result = await publishImportRow(manager, row(), open, { fileName: 'T.xlsx', readFiledOn });
    expect(readFiledOn).toHaveBeenCalledWith('inst-1');
    expect(result.outcome).toBe('already_filed');
  });

  it('calls a 409 on another date a conflict, and writes nothing more', async () => {
    markFilingFiled.mockRejectedValue(new FilingStatusError('Already filed', 409));
    const result = await publishImportRow(
      manager,
      row({ remarks: 'ARN: AA0705260123456' }),
      { id: 'inst-1', status: 'filed', filedOn: '2026-05-08' },
      { fileName: 'T.xlsx' },
    );
    expect(result.outcome).toBe('conflict');
    expect(result.message).toMatch(/Nothing is overwritten/);
    expect(upsertFilingDetails).not.toHaveBeenCalled();
  });

  it('calls a future date invalid, and writes nothing more', async () => {
    markFilingFiled.mockRejectedValue(new FilingStatusError('The filed date cannot be in the future', 400));
    const result = await publishImportRow(manager, row({ filedOn: '2027-01-05', remarks: 'Rs. 500' }), open, { fileName: 'T.xlsx' });
    expect(result.outcome).toBe('invalid_date');
    expect(result.message).toContain('The filed date cannot be in the future');
    expect(upsertFilingDetails).not.toHaveBeenCalled();
  });

  it('records a refusal as the row error, and a missing filing without calling the filing repository', async () => {
    markFilingFiled.mockRejectedValue(new FilingStatusError('Not found', 404));
    expect(await publishImportRow(manager, row(), open, { fileName: 'T.xlsx' })).toMatchObject({ outcome: 'error', message: 'Not found' });
    markFilingFiled.mockClear();
    const missing = await publishImportRow(manager, row(), null, { fileName: 'T.xlsx' });
    expect(missing).toMatchObject({ outcome: 'error', instanceId: null });
    expect(markFilingFiled).not.toHaveBeenCalled();
  });

  it('throws anything that is not a filing refusal, so the publish stops and can be resumed', async () => {
    markFilingFiled.mockRejectedValue(new Error('connection reset'));
    await expect(publishImportRow(manager, row(), open, { fileName: 'T.xlsx' })).rejects.toThrow('connection reset');
  });

  it('saves the ARN and amount from Remarks into empty filing details only', async () => {
    markFilingFiled.mockResolvedValue(undefined as never);
    const remarks = 'Challan No. 0510308, ARN: AA0705260123456, paid Rs. 1,250';
    const filed = await publishImportRow(manager, row({ remarks }), open, { fileName: 'T.xlsx', existing: null });
    expect(upsertFilingDetails).toHaveBeenCalledWith(manager, 'inst-1', { acknowledgementNo: 'AA0705260123456', amountPaid: '1250.00' });
    expect(filed.message).toContain('Saved reference AA0705260123456 and amount 1250.00 from the remarks.');

    vi.mocked(upsertFilingDetails).mockClear();
    markFilingFiled.mockRejectedValue(new FilingStatusError('Already filed', 409));
    await publishImportRow(manager, row({ remarks }), { id: 'inst-1', status: 'filed', filedOn: '2026-05-10' }, {
      fileName: 'T.xlsx',
      existing: { acknowledgementNo: 'OLD-ARN', amountPaid: null },
    });
    expect(upsertFilingDetails).toHaveBeenCalledWith(manager, 'inst-1', { amountPaid: '1250.00' });
  });

  it('keeps the outcome when the details cannot be saved', async () => {
    markFilingFiled.mockResolvedValue(undefined as never);
    vi.mocked(upsertFilingDetails).mockRejectedValue(new Error('refused'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = await publishImportRow(manager, row({ remarks: 'ARN: AA0705260123456' }), open, { fileName: 'T.xlsx' });
    expect(result.outcome).toBe('filed');
    expect(result.message).toContain('could not be saved');
  });
});

describe('detailsFromRemarks', () => {
  it('prefers an ARN to a challan number and fills only empty fields', () => {
    expect(detailsFromRemarks('Challan No. 0510308 ARN AA0705260123456', null)).toEqual({ acknowledgementNo: 'AA0705260123456' });
    expect(detailsFromRemarks('Challan No. 0510308 Rs. 12,500', { acknowledgementNo: ' ', amountPaid: null })).toEqual({
      acknowledgementNo: '0510308',
      amountPaid: '12500.00',
    });
    expect(detailsFromRemarks('Challan No. 0510308 Rs. 12,500', { acknowledgementNo: 'X1', amountPaid: '1.00' })).toEqual({});
    expect(detailsFromRemarks('Filed on time', null)).toEqual({});
  });
});

describe('systemPublishTrackerChunk', () => {
  const instance = (id: string, month: string, status: string, filedOn: string | null) => {
    const [y, m] = month.split('-').map(Number) as [number, number];
    const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    const periodStart = `${month}-01`;
    const due = new Date(Date.UTC(y, m, 11)).toISOString().slice(0, 10);
    return { id, obligationId: 'gst-gstr-1', dueDate: due, periodStart, periodEnd: end, status, filedOn };
  };
  const calendar = [
    instance('i-apr', '2026-04', 'pending', null),
    instance('i-may', '2026-05', 'filed', '2026-06-10'),
    instance('i-jun', '2026-06', 'filed', '2026-07-09'),
    instance('i-jul', '2026-07', 'pending', null),
  ];
  const keyOf = (i: (typeof calendar)[number]) => periodKeyForInstance(i);
  const pending = [
    { id: 'r1', sheet: "Apr'26", rowNumber: 5, publishFiledOn: '2026-05-10', remarks: 'ARN AA0705260123456', periodKey: keyOf(calendar[0]!), instanceId: null },
    { id: 'r2', sheet: "May'26", rowNumber: 5, publishFiledOn: '2026-06-10', remarks: '', periodKey: keyOf(calendar[1]!), instanceId: null },
    { id: 'r3', sheet: "Jun'26", rowNumber: 5, publishFiledOn: '2026-07-11', remarks: '', periodKey: keyOf(calendar[2]!), instanceId: null },
    { id: 'r4', sheet: "Jul'26", rowNumber: 5, publishFiledOn: '2027-01-05', remarks: '', periodKey: keyOf(calendar[3]!), instanceId: null },
    { id: 'r5', sheet: "Aug'26", rowNumber: 5, publishFiledOn: '2026-09-10', remarks: '', periodKey: 'gst-gstr-1|m|2026-08', instanceId: null },
  ];
  const imp = {
    id: IMPORT_ID,
    engagementId: ENG_ID,
    status: 'publishing',
    publishedBy: manager.userId,
    fileName: 'Tracker.xlsx',
    summary: { totals: { rows: 5, withFiledDate: 5 }, publish: { startedAt: 'x', at: 'x', startedBy: 'Manager', calendarBuilt: false, processed: 0, total: 5 } },
  };

  const wire = (rows: unknown[] = pending) => {
    fake.state.select = (op) => {
      if (op.table === complianceImports) return [imp];
      if (op.table === complianceImportRows) {
        return op.grouped
          ? [
              { outcome: 'filed', n: 1 },
              { outcome: 'already_filed', n: 1 },
              { outcome: 'conflict', n: 1 },
            ]
          : rows;
      }
      if (op.table === complianceInstances) return calendar;
      if (op.table === complianceInstanceDetails) return [];
      return [];
    };
    markFilingFiled.mockImplementation(async (_ctx, id) => {
      if (id === 'i-may' || id === 'i-jun') throw new FilingStatusError('Already filed', 409);
      if (id === 'i-jul') throw new FilingStatusError('The filed date cannot be in the future', 400);
      return undefined as never;
    });
  };
  const rowOutcomes = () =>
    fake.state.ops.filter((o) => o.kind === 'update' && o.table === complianceImportRows).map((o) => (o.set as { outcome: string }).outcome);

  it('builds the calendar first, acts as the person who started it, records each outcome and marks the step done', async () => {
    wire();
    vi.mocked(systemActorContext).mockResolvedValue(manager);
    const result = await systemPublishTrackerChunk(IMPORT_ID, 40);

    expect(result).toEqual({ done: true, status: 'published' });
    expect(systemActorContext).toHaveBeenCalledWith(manager.userId);
    expect(systemGenerateComplianceInstances).toHaveBeenCalledWith(expect.any(Date), { engagementDbId: ENG_ID });
    expect(vi.mocked(systemGenerateComplianceInstances).mock.invocationCallOrder[0]!).toBeLessThan(markFilingFiled.mock.invocationCallOrder[0]!);
    expect(markFilingFiled.mock.calls.every(([ctx]) => ctx === manager)).toBe(true);
    expect(markFilingFiled).toHaveBeenCalledWith(manager, 'i-apr', { filedOn: '2026-05-10', note: "Imported from Tracker.xlsx · Apr'26 row 5", source: 'import' });
    expect(rowOutcomes()).toEqual(['filed', 'already_filed', 'conflict', 'invalid_date', 'error']);
    expect(upsertFilingDetails).toHaveBeenCalledWith(manager, 'i-apr', { acknowledgementNo: 'AA0705260123456' });

    const finished = fake.state.ops.find((o) => o.kind === 'update' && o.table === complianceImports && (o.set as { status?: string }).status === 'published');
    expect(finished).toBeTruthy();
    expect(markOnboardingStep).toHaveBeenCalledWith(manager, ENG_ID, 'import', 'done', expect.stringContaining('1 filing marked filed from Tracker.xlsx'));
  });

  it('stops after a full chunk without finishing, so the next step carries on', async () => {
    wire(pending.slice(0, 2));
    vi.mocked(systemActorContext).mockResolvedValue(manager);
    expect(await systemPublishTrackerChunk(IMPORT_ID, 2)).toEqual({ done: false, status: 'publishing' });
    expect(markOnboardingStep).not.toHaveBeenCalled();
  });

  it('finishes a project imported outside onboarding without an error', async () => {
    wire([]);
    vi.mocked(systemActorContext).mockResolvedValue(manager);
    vi.mocked(markOnboardingStep).mockRejectedValue(new Error('onboarding_not_started'));
    expect(await systemPublishTrackerChunk(IMPORT_ID, 40)).toEqual({ done: true, status: 'published' });
  });

  it('fails the publish when its starter can no longer publish, and writes no filing', async () => {
    wire();
    vi.mocked(systemActorContext).mockResolvedValue(lead);
    expect(await systemPublishTrackerChunk(IMPORT_ID, 40)).toEqual({ done: true, status: 'failed' });
    expect(markFilingFiled).not.toHaveBeenCalled();
    const failed = fake.state.ops.find((o) => o.kind === 'update' && o.table === complianceImports && (o.set as { status?: string }).status === 'failed');
    expect(failed).toBeTruthy();
  });
});

describe('who may publish', () => {
  it('refuses a project lead before anything is read', async () => {
    await expect(startTrackerPublish(lead, ENG_ID, IMPORT_ID, 'publish')).rejects.toMatchObject({ status: 403 });
    await expect(saveImportAlias(lead, { act: 'GST', form: 'GSTR 1', target: 'ignore' })).rejects.toMatchObject({ status: 403 });
    expect(getEngagementById).not.toHaveBeenCalled();
  });

  it('starts a publish from a preview only, as the manager who starts it', async () => {
    vi.mocked(getEngagementById).mockResolvedValue({ id: ENG_ID } as never);
    fake.state.select = (op) => (op.table === complianceImports ? [{ id: IMPORT_ID, engagementId: ENG_ID, status: 'published', summary: null, createdAt: new Date() }] : []);
    await expect(startTrackerPublish(manager, ENG_ID, IMPORT_ID, 'publish')).rejects.toMatchObject({ status: 409 });

    fake.state.select = (op) => (op.table === complianceImports ? [{ id: IMPORT_ID, engagementId: ENG_ID, status: 'preview', summary: null, createdAt: new Date() }] : []);
    fake.state.returning = (op) => [{ id: IMPORT_ID, engagementId: ENG_ID, createdAt: new Date(), ...(op.set as object) }];
    const view = await startTrackerPublish(manager, ENG_ID, IMPORT_ID, 'publish');
    expect(view.status).toBe('publishing');
    const started = fake.state.ops.find((o) => o.kind === 'update' && o.table === complianceImports);
    expect(started?.set).toMatchObject({ status: 'publishing', publishedBy: manager.userId });
  });
});

describe('firm aliases', () => {
  it('checks the target and stores an act-wide alias under the any-form key', () => {
    expect(aliasRecordOf({ act: 'GST', form: 'GSTR 1', target: 'obligation', obligationId: 'gst-gstr-1' })).toEqual({
      actKey: 'gst',
      formKey: 'gstr1',
      target: 'obligation',
      obligationId: 'gst-gstr-1',
      activityKey: null,
    });
    expect(aliasRecordOf({ act: 'Advance Tax', form: 'Q1', target: 'obligation', obligationId: 'it-advance-tax' }).obligationId).toBe('it-advance-tax');
    expect(aliasRecordOf({ act: 'Shop Act', form: 'Renewal', target: 'ignore', scope: 'act' })).toMatchObject({ actKey: 'shopact', formKey: '*' });
    expect(aliasRecordOf({ act: 'LUT', form: 'RFD 11', target: 'activity', activityKey: ACTIVITY.lutRenewal }).activityKey).toBe(ACTIVITY.lutRenewal);
    expect(() => aliasRecordOf({ act: 'GST', form: 'GSTR 1', target: 'obligation', obligationId: 'not-a-filing' })).toThrow(TrackerImportError);
    expect(() => aliasRecordOf({ act: 'GST', form: 'GSTR 1', target: 'activity', activityKey: 'nope' })).toThrow(TrackerImportError);
    expect(() => aliasRecordOf({ act: ' ', form: '', target: 'ignore' })).toThrow(TrackerImportError);
  });

  it('wins over the default rules, and a pair alias wins over an act-wide one', () => {
    expect(createAliasLookup([])({ act: 'GST', form: 'GSTR 1' })).toMatchObject({ kind: 'obligation', obligationId: 'gst-gstr-1', source: 'default' });
    const actWide = aliasRecordOf({ act: 'GST', form: 'anything', target: 'ignore', scope: 'act' });
    const pair = aliasRecordOf({ act: 'GST', form: 'GSTR 1', target: 'obligation', obligationId: 'gst-gstr-3b' });
    const lookup = createAliasLookup([actWide, pair]);
    expect(lookup({ act: 'GST', form: 'GSTR-1' })).toMatchObject({ kind: 'obligation', obligationId: 'gst-gstr-3b', source: 'firm' });
    expect(lookup({ act: 'GST', form: 'GSTR 3B' })).toMatchObject({ kind: 'ignore', source: 'firm' });
  });

  it('are read before the default rules when a lead previews a tracker', async () => {
    vi.mocked(getEngagementById).mockResolvedValue({ id: ENG_ID, complianceStartOn: '2026-04-01' } as never);
    const firm = [
      { id: 'a1', ...aliasRecordOf({ act: 'GST', form: 'GSTR 1', target: 'ignore' }), createdAt: new Date() },
      { id: 'a2', ...aliasRecordOf({ act: 'Export Desk', form: 'Bond', target: 'activity', activityKey: ACTIVITY.lutRenewal, scope: 'act' }), createdAt: new Date() },
    ];
    fake.state.select = (op) => (op.table === complianceImportAliases ? firm : []);
    fake.state.returning = (op) => [{ id: IMPORT_ID, createdAt: new Date(), ...(op.values as object) }];
    const bytes = await buildTrackerWorkbook([
      {
        name: "Apr'26",
        title: 'Compliances for the month of April 2026',
        signature: true,
        rows: [
          [1, 'GST', 'GSTR 1', d('2026-05-11'), d('2026-05-10'), ''],
          [2, 'GST', 'GSTR 3B', d('2026-05-20'), d('2026-05-19'), ''],
          [3, 'Export Desk', 'Bond renewal', d('2026-05-31'), d('2026-05-30'), ''],
        ],
      },
    ]);

    const view = await createTrackerImport(lead, ENG_ID, { fileName: 'Tracker.xlsx', bytes: new Uint8Array(bytes) });
    expect(view.status).toBe('preview');
    const inserted = fake.state.ops.find((o) => o.kind === 'insert' && o.table === complianceImportRows)?.values as {
      form: string;
      outcome: string;
      obligationId: string | null;
      activityKey: string | null;
      aliasRule: string | null;
    }[];
    const byForm = new Map(inserted.map((r) => [r.form, r]));
    expect(byForm.get('GSTR 1')).toMatchObject({ outcome: 'ignored', obligationId: null, aliasRule: 'firm: gst|gstr1' });
    expect(byForm.get('GSTR 3B')).toMatchObject({ obligationId: 'gst-gstr-3b', aliasRule: expect.stringMatching(/^default: /) });
    expect(byForm.get('Bond renewal')).toMatchObject({ activityKey: ACTIVITY.lutRenewal, aliasRule: 'firm: exportdesk|*' });
    // A preview changes nothing on the calendar.
    expect(markFilingFiled).not.toHaveBeenCalled();
    expect(systemGenerateComplianceInstances).not.toHaveBeenCalled();
  });
});
