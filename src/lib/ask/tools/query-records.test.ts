// @vitest-environment node
import { describe, expect, it, vi, type Mock } from 'vitest';

vi.mock('@/db/repositories/tasks', () => ({ listTasks: vi.fn() }));
vi.mock('@/db/repositories/document-requests', () => ({ listDocumentRequests: vi.fn() }));
vi.mock('./connectors/receivables', () => ({ readSheets: vi.fn() }));

import { getActiveCatalogItems } from '@/data/checklist';
import type { StaffAreaContext } from './staff-areas';
import type { StaffEngagement } from './staff';
import { createQueryRecordsTool, ENTITIES, queryRecords, type QueryRecordsDeps } from './query-records';

const NOW = new Date('2026-12-01T06:00:00Z');
const firstStep = getActiveCatalogItems()[0]!;

const eng = (id: string, companyName: string, extra: Record<string, unknown> = {}): StaffEngagement =>
  ({
    dbId: `db-${id}`,
    engagement: { id, slug: id, clientId: `c-${id}`, companyName, companyType: 'domestic', stage: 'Pre-Incorporation', health: 'on-track', createdAt: '2026-10-01T00:00:00Z', internId: 'i1', adminId: 'a1', ...extra },
    state: id === 'webpt' ? { [firstStep.id]: { status: 'completed', completedOn: '2026-11-02' } } : {},
  }) as unknown as StaffEngagement;

const filing = (engagementId: string, companyName: string, compliance: string, dueDate: string, filedOn: string | null = null) => ({
  id: `${engagementId}-${compliance}-${dueDate}`,
  engagementId,
  companyName,
  compliance,
  particular: compliance === 'GST' ? 'GSTR-3B' : 'TDS return',
  authority: 'Govt',
  frequency: 'Monthly',
  dueDate,
  filedOn,
  periodLabel: 'Nov 2026',
  fyLabel: 'FY 2026-27',
  rawStatus: 'pending',
  obligationId: 'o1',
  windowFrom: null,
  windowTo: null,
});

const sac = (role = 'intern'): StaffAreaContext =>
  ({
    ctx: { userId: 'u1', role, internId: 'i1', chat: true },
    data: {
      engagements: [eng('webpt', 'Web PT Pvt Ltd'), eng('bonterra', 'Bonterra India', { companyType: 'foreign', health: 'at-risk' })],
      filings: [
        filing('db-webpt', 'Web PT Pvt Ltd', 'GST', '2026-12-03'),
        filing('db-bonterra', 'Bonterra India', 'GST', '2026-12-20'),
        filing('db-bonterra', 'Bonterra India', 'Income Tax', '2026-12-02'),
        filing('db-webpt', 'Web PT Pvt Ltd', 'GST', '2026-11-20', '2026-11-18'),
      ],
      now: NOW,
    },
  }) as unknown as StaffAreaContext;

type MockDeps = { listTasks: Mock; listDocumentRequests: Mock; readSheets: Mock };
const asDeps = (d: MockDeps) => d as unknown as QueryRecordsDeps;

const deps = (): MockDeps => ({
  listTasks: vi.fn(async () => [
    { id: 't1', engagementId: 'db-webpt', checklistKey: '', title: 'Collect PAN', status: 'in-progress', assigneeId: 'u1', dueAt: '2026-12-05' },
    { id: 't2', engagementId: 'db-bonterra', checklistKey: '', title: 'Draft MOA', status: 'not-started', assigneeId: 'u2', dueAt: '2026-12-10' },
  ]),
  listDocumentRequests: vi.fn(async () => [
    { id: 'r1', engagementId: 'webpt', taskId: 't1', label: 'PAN card', status: 'pending', requestedBy: 'u1', dueAt: '2026-12-04' },
    { id: 'r2', engagementId: 'db-bonterra', taskId: 't2', label: 'Board resolution', status: 'approved', requestedBy: 'u1' },
  ]),
  readSheets: vi.fn(async () => [
    {
      sheetId: 's1',
      sheetName: 'Summit',
      invoices: [
        { id: 'i1', invoiceMonth: '2026-10-01', clientName: 'Acme', invoiceNo: 'INV-1', dueDate: '2026-11-15', amountInr: 50000, status: 'open', paidOn: null, promisedOn: null },
        { id: 'i2', invoiceMonth: '2026-10-01', clientName: 'Zen', invoiceNo: 'INV-2', dueDate: '2026-12-15', amountInr: 25000, status: 'open', paidOn: null, promisedOn: null, disputed: true },
        { id: 'i3', invoiceMonth: '2026-09-01', clientName: 'Acme', invoiceNo: 'INV-0', dueDate: '2026-10-15', amountInr: 0, status: 'received', paidOn: '2026-10-10', promisedOn: null },
      ],
    },
  ]),
});

type Result = { entity: string; count: number; rows: Array<Record<string, unknown>>; countBy?: Record<string, number>; totalInr?: number; error?: string; message?: string };
const q = (input: Record<string, unknown>, d = deps(), s = sac()) => queryRecords(s, input, asDeps(d)) as Promise<Result>;

describe('queryRecords, one test per allow-listed entity', () => {
  it('lists exactly the seven entities', () => {
    expect(Object.keys(ENTITIES)).toEqual(['clients', 'projects', 'steps', 'tasks', 'requests', 'compliances', 'receivables']);
  });

  it('clients: one row per client from the scoped staff data', async () => {
    const r = await q({ entity: 'clients', filters: [{ field: 'companyType', op: 'eq', value: 'foreign' }] });
    expect(r.rows).toEqual([expect.objectContaining({ company: 'Bonterra India', projects: 1 })]);
  });

  it('projects: route keys, health and steps done', async () => {
    const r = await q({ entity: 'projects', sortBy: 'stepsDone', descending: true, fields: ['project', 'stepsDone'] });
    expect(r.rows[0]).toEqual({ project: 'webpt', stepsDone: 1 });
    expect(r.count).toBe(2);
  });

  it('steps: every catalog step of each project, with its status', async () => {
    const r = await q({ entity: 'steps', filters: [{ field: 'status', op: 'eq', value: 'completed' }] });
    expect(r.rows).toEqual([expect.objectContaining({ project: 'webpt', stepId: firstStep.id, step: firstStep.title, completedOn: '2026-11-02' })]);
    const all = await q({ entity: 'steps', countBy: 'project' });
    expect(all.countBy).toEqual({ webpt: getActiveCatalogItems().length, bonterra: getActiveCatalogItems().length });
  });

  it('tasks: read through listTasks with the caller context', async () => {
    const d = deps();
    const r = await q({ entity: 'tasks', filters: [{ field: 'assignedToMe', op: 'eq', value: true }] }, d);
    expect(d.listTasks).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1', chat: true }));
    expect(r.rows).toEqual([expect.objectContaining({ company: 'Web PT Pvt Ltd', title: 'Collect PAN', dueAt: '2026-12-05' })]);
  });

  it('requests: read through listDocumentRequests, matched by app or database id', async () => {
    const d = deps();
    const r = await q({ entity: 'requests', filters: [{ field: 'status', op: 'in', value: ['pending', 'uploaded'] }] }, d);
    expect(d.listDocumentRequests).toHaveBeenCalledTimes(1);
    expect(r.rows).toEqual([expect.objectContaining({ company: 'Web PT Pvt Ltd', label: 'PAN card', status: 'pending' })]);
  });

  it('compliances: "which clients have GST filings due this week"', async () => {
    const r = await q({
      entity: 'compliances',
      filters: [
        { field: 'compliance', op: 'contains', value: 'gst' },
        { field: 'dueDate', op: 'gte', value: '2026-11-30' },
        { field: 'dueDate', op: 'lte', value: '2026-12-06' },
        { field: 'filedOn', op: 'empty' },
      ],
      countBy: 'company',
    });
    expect(r.countBy).toEqual({ 'Web PT Pvt Ltd': 1 });
    expect(r.rows).toEqual([expect.objectContaining({ project: 'webpt', particular: 'GSTR-3B', dueDate: '2026-12-03' })]);
  });

  it('receivables: read through the receivables sheets, with a total', async () => {
    const d = deps();
    const r = await q({ entity: 'receivables', filters: [{ field: 'status', op: 'eq', value: 'open' }, { field: 'amountInr', op: 'gt', value: 1000 }] }, d);
    expect(d.readSheets).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1' }), {});
    expect(r.count).toBe(2);
    expect(r.totalInr).toBe(75000);
    const disputed = await q({ entity: 'receivables', filters: [{ field: 'disputed', op: 'eq', value: true }] }, d);
    expect(disputed.rows.map((x) => x.invoiceNo)).toEqual(['INV-2']);
  });

  it('passes a repository refusal through as not_available', async () => {
    const d = deps();
    d.listTasks.mockRejectedValueOnce(new Error('forbidden'));
    d.readSheets.mockResolvedValueOnce({ error: 'not_available' });
    expect(await q({ entity: 'tasks' }, d)).toMatchObject({ error: 'not_available' });
    expect(await q({ entity: 'receivables' }, d)).toMatchObject({ error: 'not_available' });
  });
});

describe('queryRecords refuses anything off the allow-list', () => {
  const tool = createQueryRecordsTool(asDeps(deps()));
  const run = (input: Record<string, unknown>, s = sac()) => tool.run(s, input) as Promise<Result>;

  it('refuses an unknown entity, including inherited names, and reads nothing', async () => {
    const d = deps();
    const t = createQueryRecordsTool(asDeps(d));
    for (const entity of ['users', 'credentials', 'toString', '__proto__', '']) {
      expect(await t.run(sac(), { entity }), entity).toMatchObject({ error: 'refused' });
    }
    expect(d.listTasks).not.toHaveBeenCalled();
    expect(d.readSheets).not.toHaveBeenCalled();
  });

  it('refuses an unknown field in filters, sortBy, countBy or fields', async () => {
    for (const input of [
      { entity: 'clients', filters: [{ field: 'pan', op: 'eq', value: 'x' }] },
      { entity: 'tasks', sortBy: 'assigneeId' },
      { entity: 'requests', countBy: 'fileKey' },
      { entity: 'receivables', fields: ['client', 'partnerId'] },
      { entity: 'projects', filters: [{ field: 'constructor', op: 'eq' }] },
    ]) {
      expect(await run(input), JSON.stringify(input)).toMatchObject({ error: 'refused', message: expect.stringContaining('is not a field') });
    }
  });

  it('refuses an unknown filter op', async () => {
    expect(await run({ entity: 'clients', filters: [{ field: 'company', op: 'regex', value: '.*' }] })).toMatchObject({ error: 'refused' });
  });

  it('is not offered to a client', async () => {
    expect(await run({ entity: 'clients' }, { ...sac(), ctx: { userId: 'c', role: 'client' } } as unknown as StaffAreaContext)).toMatchObject({ error: 'not_available' });
  });
});
