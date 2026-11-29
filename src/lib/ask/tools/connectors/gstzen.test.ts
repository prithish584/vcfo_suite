// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';
import type { FilingRow } from '@/lib/compliance/filings';
import type { StaffData, StaffEngagement } from '../staff';

vi.mock('@/db/repositories/gst-agent-scope', () => {
  class GstAgentError extends Error {
    constructor(
      message: string,
      readonly status: number,
    ) {
      super(message);
    }
  }
  return { GstAgentError };
});
const session = vi.fn();
vi.mock('@/db/repositories/gstn-sessions', () => ({ getEngagementGstnSession: (...a: unknown[]) => session(...a) }));
const runs = vi.fn();
vi.mock('@/db/repositories/gst-returns', () => ({ listGstReturnRuns: (...a: unknown[]) => runs(...a) }));
const notices = vi.fn();
vi.mock('@/db/repositories/gst-notices', () => ({ listGstNotices: (...a: unknown[]) => notices(...a) }));
const check = vi.fn();
vi.mock('@/lib/gstzen/notices', () => ({ checkGstinOnGstn: (...a: unknown[]) => check(...a) }));
vi.mock('@/lib/gstzen/gate', () => ({ gstzenGate: async () => ({ open: false, status: 503, message: 'GSTZen is not set up for this deployment yet.' }) }));

const { createGstzenTools, GSTZEN_TOOLS, periodArg } = await import('./gstzen');
const { GstAgentError } = (await import('@/db/repositories/gst-agent-scope')) as unknown as { GstAgentError: new (m: string, s: number) => Error };
const { blocksFromConnectorDocsResult } = await import('@/lib/ask/templates/from-connectors-docs');

const lead = { userId: 'lead-1', role: 'intern', internId: 'i-1' } as unknown as AuthContext;
const client = { userId: 'c-1', role: 'client' } as unknown as AuthContext;
const GSTIN = '29AAKCK1234F1Z5';

const eng = (dbId: string, id: string, companyName: string) => ({ dbId, engagement: { id, slug: id, companyName, stage: 'Compliance' }, state: {} }) as unknown as StaffEngagement;
const kestrel = eng('db-kes', 'kestrel', 'Kestrel Analytics Private Limited');
const bonterra = eng('db-bon', 'bonterra', 'Bonterra India Private Limited');
const filing = (p: Partial<FilingRow>): FilingRow =>
  ({ id: 'x', engagementId: 'db-kes', companyName: 'Kestrel', compliance: 'GST', particular: 'GSTR-3B', authority: 'GSTN', frequency: 'Monthly', dueDate: '2026-11-20', filedOn: null, periodLabel: 'Oct 2026', fyLabel: null, rawStatus: '', obligationId: 'o', ...p }) as FilingRow;
const data: StaffData = {
  engagements: [kestrel, bonterra],
  filings: [
    filing({}),
    filing({ particular: 'GSTR-1', dueDate: '2026-12-11', periodLabel: 'Nov 2026' }),
    filing({ dueDate: '2026-10-20', filedOn: '2026-10-18', periodLabel: 'Sep 2026' }),
    filing({ compliance: 'Income Tax', particular: 'Advance tax', dueDate: '2026-12-15' }),
    filing({ engagementId: 'db-bon' }),
  ],
  now: new Date('2026-11-29T10:00:00Z'),
};

const open = { gate: async () => ({ open: true as const }) };
const tools = createGstzenTools(open);
const run = (name: string, input: Record<string, unknown>, ctx: AuthContext = lead, t = tools) => t[name]!.run({ ctx, data }, input) as Promise<Record<string, unknown>>;

beforeEach(() => {
  vi.clearAllMocks();
  session.mockImplementation(async (_ctx: AuthContext, dbId: string) => ({ gstin: dbId === 'db-kes' ? GSTIN : null, session: dbId === 'db-kes' ? { status: 'active' } : null, companyName: '' }));
  runs.mockResolvedValue([
    { form: 'gstr3b', period: '102026', status: 'filed', arn: 'AA2910260012345', filedAt: new Date('2026-11-19T10:00:00Z'), error: null },
    { form: 'gstr1', period: '112026', status: 'failed', arn: null, filedAt: null, error: 'Signatory ABCDE1234F not authorised' },
  ]);
  notices.mockResolvedValue([
    { id: 'n1', gstin: GSTIN, refId: 'ZD2911260000001', arn: null, noticeType: 'ASMT-10', issuedOn: '2026-11-01', dueOn: '2026-11-20', period: 'FY 2025-26', state: 'open', documents: [], fetchedAt: '' },
    { id: 'n2', gstin: GSTIN, refId: 'ZD2911260000002', arn: null, noticeType: 'REG-03', issuedOn: '2026-09-01', dueOn: null, period: null, state: 'replied', documents: [], fetchedAt: '' },
  ]);
});

describe('the gate', () => {
  it('answers "not set up" for every tool when GSTZen is not configured or the agent is off', async () => {
    for (const name of Object.keys(GSTZEN_TOOLS)) {
      const out = await run(name, { company: 'Kestrel' }, lead, GSTZEN_TOOLS);
      expect(out).toEqual({ error: 'not_set_up', message: 'GSTZen is not set up for this deployment yet.' });
    }
    expect(session).not.toHaveBeenCalled();
    expect(check).not.toHaveBeenCalled();
  });

  it('refuses the client shell before any read', async () => {
    expect((await run('getGstReturnStatus', { company: 'Kestrel' }, client)).error).toBe('not_available');
    expect(session).not.toHaveBeenCalled();
  });
});

describe('getGstReturnStatus', () => {
  it('reads the runs and the GST filings of one client in scope, PAN masked, GSTIN whole', async () => {
    const out = await run('getGstReturnStatus', { company: 'kestrel' });
    expect(runs).toHaveBeenCalledWith(lead, 'db-kes', {});
    expect(out).toMatchObject({ company: 'Kestrel Analytics Private Limited', gstin: GSTIN, gstnSession: 'active', count: 2 });
    const returns = out.returns as Array<Record<string, unknown>>;
    expect(returns[0]).toMatchObject({ form: 'GSTR-3B', period: 'Oct 2026', status: 'filed', arn: 'AA2910260012345', filedOn: '2026-11-19' });
    expect(returns[1]!.error).toBe('Signatory XXXXXX234F not authorised');
    const filings = out.filings as Array<Record<string, unknown>>;
    expect(filings.map((f) => `${f.item}:${f.status}`)).toEqual(['GSTR-3B:overdue', 'GSTR-1:open', 'GSTR-3B:filed']);
  });

  it('finds the client by GSTIN and narrows to a form and a period', async () => {
    await run('getGstReturnStatus', { gstin: GSTIN.toLowerCase(), form: 'gstr3b', period: 'Oct 2026' });
    expect(runs).toHaveBeenCalledWith(lead, 'db-kes', { form: 'gstr3b', period: '102026' });
  });

  it('says no match for a GSTIN outside the caller scope, and for a company with another GSTIN', async () => {
    expect((await run('getGstReturnStatus', { gstin: '27AAACB1234C1Z9' })).error).toBe('no_match');
    expect((await run('getGstReturnStatus', { company: 'Kestrel', gstin: '27AAACB1234C1Z9' })).error).toBe('no_match');
    expect((await run('getGstReturnStatus', { company: 'Nobody' })).error).toBe('no_match');
  });

  it('turns a repository refusal into a sentence', async () => {
    runs.mockRejectedValue(new GstAgentError('Not permitted on this engagement.', 403));
    expect(await run('getGstReturnStatus', { company: 'Kestrel' })).toEqual({ error: 'not_available', message: 'Not permitted on this engagement.' });
  });

  it('draws a table of the runs, or of the filings when there are no runs', async () => {
    const out = await run('getGstReturnStatus', { company: 'Kestrel' });
    const [block] = blocksFromConnectorDocsResult('getGstReturnStatus', out, 'admin')!;
    expect(block).toMatchObject({ type: 'table', columns: ['Return', 'Period', 'Status', 'ARN', 'Filed on'], rows: [['GSTR-3B', 'Oct 2026', 'Filed', 'AA2910260012345', '19 Nov 2026'], ['GSTR-1', 'Nov 2026', 'Failed', '—', '—']] });
    runs.mockResolvedValue([]);
    const [filings] = blocksFromConnectorDocsResult('getGstReturnStatus', await run('getGstReturnStatus', { company: 'Kestrel' }), 'client')!;
    expect(filings).toMatchObject({ type: 'table', columns: ['Filing', 'Period', 'Due', 'Status'] });
  });
});

describe('listGstNotices', () => {
  it('lists one client\'s notices, open first', async () => {
    const out = await run('listGstNotices', { company: 'Kestrel' });
    expect(notices).toHaveBeenCalledWith(lead, 'db-kes');
    expect(out.count).toBe(2);
    expect((out.top as Array<Record<string, unknown>>)[0]).toMatchObject({ company: 'Kestrel Analytics Private Limited', gstin: GSTIN, noticeType: 'ASMT-10', state: 'open' });
  });

  it('reads every project in scope when no client is named, skipping a refused one', async () => {
    notices.mockImplementation(async (_ctx: AuthContext, dbId: string) => {
      if (dbId === 'db-bon') throw new GstAgentError('Not permitted on this engagement.', 403);
      return [{ id: 'n1', gstin: GSTIN, refId: 'R1', arn: null, noticeType: 'ASMT-10', issuedOn: null, dueOn: '2026-11-20', period: null, state: 'open', documents: [], fetchedAt: '' }];
    });
    const out = await run('listGstNotices', { openOnly: true });
    expect(notices).toHaveBeenCalledTimes(2);
    expect(out.count).toBe(1);
  });

  it('draws records, a passed reply date in red', async () => {
    const out = await run('listGstNotices', { company: 'Kestrel' });
    const [block] = blocksFromConnectorDocsResult('listGstNotices', out, 'admin', { role: 'admin' } as never)!;
    expect(block).toMatchObject({ type: 'records', title: 'GST notices', items: [{ title: 'ASMT-10', status: 'Open', tone: 'bad', due: '20 Nov 2026' }, { title: 'REG-03', status: 'Replied', tone: 'ok' }] });
    // Records are a staff block; a client answer gets none.
    expect(blocksFromConnectorDocsResult('listGstNotices', out, 'client')).toBeNull();
  });
});

describe('checkGstin', () => {
  it('returns the check without the principal address', async () => {
    check.mockResolvedValue({ gstin: GSTIN, valid: true, legalName: 'KESTREL ANALYTICS PRIVATE LIMITED', tradeName: null, status: 'Active', registeredOn: '2026-01-05', taxpayerType: 'Regular', constitution: 'Private Limited Company', state: 'Karnataka', jurisdiction: 'Bengaluru', principalAddress: '12 MG Road' });
    const out = await run('checkGstin', { company: 'Kestrel' });
    expect(check).toHaveBeenCalledWith(lead, 'db-kes');
    expect(out).toMatchObject({ gstin: GSTIN, valid: true, status: 'Active', jurisdiction: 'Bengaluru' });
    expect(JSON.stringify(out)).not.toContain('MG Road');
  });

  it('says what to do when no GSTIN is recorded', async () => {
    check.mockRejectedValue(new GstAgentError('Record a valid GSTIN first.', 409));
    expect(await run('checkGstin', { company: 'Kestrel' })).toEqual({ error: 'refused', message: 'Record a valid GSTIN first.' });
  });
});

describe('periodArg', () => {
  it('reads the period words people type', () => {
    expect(periodArg('102026', null)).toBe('102026');
    expect(periodArg('Oct 2026', 'gstr3b')).toBe('102026');
    expect(periodArg('october-2026', null)).toBe('102026');
    expect(periodArg('FY 2025-26', 'gstr9')).toBe('032026');
    expect(periodArg('2025-26', 'gstr3b')).toBeNull();
    expect(periodArg('soon', null)).toBeNull();
  });
});
