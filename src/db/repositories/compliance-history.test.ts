import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuthContext } from '@/auth/guards';

/**
 * Filings done before go-live (migration 0089). Staff who reach a project read and add rows;
 * admins and managers remove them; a client never sees them. A row must cover a period that ends
 * before go-live and must not be in the live calendar. Fake data only.
 */

type Row = Record<string, unknown>;

const tables = { history: [] as Row[], instances: [] as Row[], importRows: [] as Row[] };
const inserted: Row[] = [];
const updated: Row[] = [];
const deleted: string[] = [];

vi.mock('server-only', () => ({}));

/** A chain whose result depends on the table named in `from`. */
function selectChain() {
  let rows: () => Row[] = () => [];
  const self: Record<string, unknown> = { then: (resolve: (v: Row[]) => unknown) => resolve(rows()) };
  self.from = (t: { _name?: string }) => {
    const name = (t as Record<symbol, string>)[Symbol.for('drizzle:Name')];
    rows = () => (name === 'compliance_history' ? tables.history : name === 'compliance_instances' ? tables.instances : name === 'compliance_import_rows' ? tables.importRows : []);
    return self;
  };
  for (const m of ['where', 'orderBy', 'limit']) self[m] = () => self;
  return self;
}

vi.mock('@/db/client', () => ({
  db: {
    select: () => selectChain(),
    insert: () => ({
      values: (v: Row) => {
        const clash = tables.history.some((h) => h.periodKey === v.periodKey);
        const row = { id: `00000000-0000-4000-8000-00000000000${inserted.length + 1}`, createdAt: new Date('2026-12-12T10:00:00Z'), reference: null, proofUrl: null, note: null, importId: null, ...v };
        if (!clash) {
          inserted.push(row);
          tables.history.push(row);
        }
        const out = { returning: () => Promise.resolve(clash ? [] : [row]) };
        return { onConflictDoNothing: () => out };
      },
    }),
    update: () => ({ set: (v: Row) => ({ where: () => { updated.push(v); return Promise.resolve(); } }) }),
    delete: () => ({
      where: () => ({
        returning: () => {
          const row = tables.history[0];
          if (!row) return Promise.resolve([]);
          deleted.push(String(row.id));
          tables.history = tables.history.slice(1);
          return Promise.resolve([row]);
        },
      }),
    }),
  },
}));

const engagement: Row = { id: '11111111-1111-4111-8111-111111111111', complianceStartOn: '2026-04-01' };
let reachable = true;
vi.mock('@/db/repositories/engagements/read', () => ({
  getEngagementById: async () => (reachable ? { ...engagement } : null),
}));

const { addComplianceHistory, listComplianceHistory, removeComplianceHistory, saveTrackerHistory, ComplianceHistoryError } = await import(
  '@/db/repositories/compliance-history'
);

const admin = { userId: 'u-admin', email: 'a@vcfo.local', name: 'Asha', role: 'admin' } as AuthContext;
const lead = { userId: 'u-lead', email: 'l@vcfo.local', name: 'Lena', role: 'intern' } as AuthContext;
const client = { userId: 'u-client', email: 'c@vcfo.local', name: 'C', role: 'client' } as AuthContext;
const ENG = 'acme';

beforeEach(() => {
  tables.history = [];
  tables.instances = [];
  tables.importRows = [];
  inserted.length = 0;
  updated.length = 0;
  deleted.length = 0;
  reachable = true;
});

async function refusal(p: Promise<unknown>): Promise<{ message: string; status: number }> {
  try {
    await p;
  } catch (err) {
    if (err instanceof ComplianceHistoryError) return { message: err.message, status: err.status };
    throw err;
  }
  throw new Error('expected a refusal');
}

describe('compliance history', () => {
  it('lists the go-live day and the filing options for staff, and nothing for a client', async () => {
    const state = await listComplianceHistory(lead, ENG);
    expect(state?.goLive).toBe('2026-04-01');
    expect(state?.canAdd).toBe(true);
    expect(state?.canRemove).toBe(false);
    expect(state?.options.some((o) => o.id === 'gst-gstr-3b')).toBe(true);
    expect(await listComplianceHistory(client, ENG)).toBeNull();
  });

  it('records a monthly return filed before go-live, with no calendar row', async () => {
    const row = await addComplianceHistory(lead, ENG, {
      obligationId: 'gst-gstr-3b',
      month: '2026-03',
      filedOn: '2026-04-18',
      reference: 'AA0000000000TEST',
      proofUrl: 'https://example.test/proof.pdf',
    });
    expect(row).toMatchObject({ periodLabel: 'Mar 2026', filedOn: '2026-04-18', source: 'manual', reference: 'AA0000000000TEST' });
    expect(inserted[0]).toMatchObject({ periodKey: 'gst-gstr-3b|m|2026-03', createdBy: 'u-lead' });
  });

  it('refuses a period that does not end before go-live', async () => {
    const r = await refusal(addComplianceHistory(lead, ENG, { obligationId: 'gst-gstr-3b', month: '2026-04' }));
    expect(r.message).toMatch(/does not end before the go-live month/);
  });

  it('refuses a period that is already in the live calendar', async () => {
    tables.instances = [{ obligationId: 'gst-gstr-3b', dueDate: '2026-04-20', periodStart: '2026-03-01', periodEnd: '2026-03-31' }];
    const r = await refusal(addComplianceHistory(lead, ENG, { obligationId: 'gst-gstr-3b', month: '2026-03' }));
    expect(r.status).toBe(409);
    expect(r.message).toMatch(/live calendar/);
  });

  it('refuses a proof link that is not https, a future date and a second copy', async () => {
    expect((await refusal(addComplianceHistory(lead, ENG, { obligationId: 'gst-gstr-3b', month: '2026-03', proofUrl: 'http://example.test/x' }))).message).toMatch(/https/);
    expect((await refusal(addComplianceHistory(lead, ENG, { obligationId: 'gst-gstr-3b', month: '2026-03', filedOn: '2999-01-01' }))).message).toMatch(/future/);
    await addComplianceHistory(lead, ENG, { obligationId: 'gst-gstr-3b', month: '2026-03' });
    const again = await refusal(addComplianceHistory(lead, ENG, { obligationId: 'gst-gstr-3b', month: '2026-03' }));
    expect(again.status).toBe(409);
    expect(again.message).toMatch(/already recorded/);
  });

  it('lets a client add nothing, and only admins and managers remove', async () => {
    expect((await refusal(addComplianceHistory(client, ENG, { obligationId: 'gst-gstr-3b', month: '2026-03' }))).status).toBe(403);
    await addComplianceHistory(lead, ENG, { obligationId: 'gst-gstr-3b', month: '2026-03' });
    const id = String(inserted[0]!.id);
    expect((await refusal(removeComplianceHistory(lead, ENG, id))).status).toBe(403);
    await removeComplianceHistory(admin, ENG, id);
    expect(deleted).toEqual([id]);
  });

  it('saves tracker rows before go-live with a filed date, and never overwrites a different date', async () => {
    tables.importRows = [
      { id: 'r1', obligationId: 'gst-gstr-3b', periodKey: 'gst-gstr-3b|m|2026-02', filedOn: '2026-03-19', remarks: 'filed late', outcome: 'before_start' },
      { id: 'r2', obligationId: 'gst-gstr-3b', periodKey: 'gst-gstr-3b|m|2026-01', filedOn: '2026-02-20', remarks: null, outcome: 'before_start' },
    ];
    tables.history = [{ id: 'h0', periodKey: 'gst-gstr-3b|m|2026-01', filedOn: '2026-02-18' }];
    const result = await saveTrackerHistory(admin, { engagementDbId: String(engagement.id), importId: 'imp-1' });
    expect(result).toEqual({ saved: 1, already: 0, differs: 1 });
    expect(inserted[0]).toMatchObject({ periodKey: 'gst-gstr-3b|m|2026-02', filedOn: '2026-03-19', source: 'tracker', note: 'Tracker remarks: filed late' });
    expect(updated.map((u) => u.outcome)).toEqual(['history', 'before_start']);
  });
});
