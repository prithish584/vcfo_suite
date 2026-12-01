import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';
import type { ActionContext } from '../types';

const getEngagementById = vi.fn();
const updateEngagement = vi.fn();
const listTasks = vi.fn();
const updateTask = vi.fn();
const listDocumentRequests = vi.fn();
const updateDocumentRequest = vi.fn();
vi.mock('@/db/repositories/engagements', () => ({
  getEngagementById: (...a: unknown[]) => getEngagementById(...a),
  updateEngagement: (...a: unknown[]) => updateEngagement(...a),
  checklistStateFromRow: () => ({}),
}));
vi.mock('@/db/repositories/tasks', () => ({
  listTasks: (...a: unknown[]) => listTasks(...a),
  updateTask: (...a: unknown[]) => updateTask(...a),
}));
vi.mock('@/db/repositories/document-requests', () => ({
  listDocumentRequests: (...a: unknown[]) => listDocumentRequests(...a),
  updateDocumentRequest: (...a: unknown[]) => updateDocumentRequest(...a),
}));
vi.mock('@/db/repositories/engagement-recipients', () => ({ resolveEngagementRecipients: vi.fn() }));
vi.mock('@/db/repositories/ask-attachments', () => ({ getOwnAskAttachments: vi.fn() }));
vi.mock('@/storage/s3', () => ({ getObjectBuffer: vi.fn() }));
vi.mock('../statuses', () => ({ STATUS_WORD: { 'not-started': 'Not started', 'in-progress': 'In progress', completed: 'Done', 'not-applicable': 'Not applicable' } }));

const { updateRecord, updateInput } = await import('./update');

const lead: AuthContext = { userId: 'u-lead', email: 'lead@x.test', name: 'Lead', role: 'intern' };
const actx: ActionContext = { auth: lead, engagementId: null, conversationId: 'c1', runId: null, now: new Date('2026-12-01T10:00:00Z'), via: 'ask' };
const WEBPT = { id: '11111111-1111-4111-8111-111111111111', companyName: 'Web PT Pvt Ltd', stage: 'Pre-Incorporation', health: 'on-track' };
const OTHER = '22222222-2222-4222-8222-222222222222';

const tasks = () => [
  { id: 't-1', engagementId: WEBPT.id, checklistKey: '', title: 'Collect PAN copies', status: 'in-progress', dueAt: '2026-12-05', notes: '' },
  { id: 't-2', engagementId: WEBPT.id, checklistKey: '', title: 'Draft MOA', status: 'not-started' },
  { id: 't-3', engagementId: OTHER, checklistKey: '', title: 'Collect PAN copies', status: 'in-progress' },
];
const requests = () => [
  { id: 'r-1', engagementId: WEBPT.id, taskId: '', label: 'PAN card', status: 'pending', requestedBy: 'u' },
  { id: 'r-2', engagementId: WEBPT.id, taskId: '', label: 'Address proof', status: 'uploaded', requestedBy: 'u' },
  { id: 'r-3', engagementId: OTHER, taskId: '', label: 'PAN card', status: 'pending', requestedBy: 'u' },
];

beforeEach(() => {
  vi.clearAllMocks();
  getEngagementById.mockResolvedValue(WEBPT);
  listTasks.mockResolvedValue(tasks());
  listDocumentRequests.mockResolvedValue(requests());
  updateTask.mockResolvedValue({ id: 'ok' });
  updateDocumentRequest.mockResolvedValue({ id: 'ok' });
  updateEngagement.mockResolvedValue({ id: WEBPT.id });
});

const base = { engagementId: WEBPT.id };

describe('records.update', () => {
  it('is a staff T2 action with an object schema the agent can be offered', async () => {
    expect(updateRecord.tier).toBe('T2');
    expect(updateRecord.roles).not.toContain('client');
    const { z } = await import('zod');
    const schema = z.toJSONSchema(updateInput, { io: 'input', unrepresentable: 'any' }) as { type: string; properties: Record<string, unknown> };
    expect(schema.type).toBe('object');
    expect(Object.keys(schema.properties)).toEqual(['engagementId', 'entity', 'field', 'record', 'value']);
  });

  it("'Set WebPT's PAN status to received' gives a card, and accepting it updates the request", async () => {
    const input = updateInput.parse({ ...base, entity: 'request', record: 'PAN', field: 'status', value: 'received' });
    const draft = (await updateRecord.preview(actx, input))!;
    const row = draft.rows[0]!;
    expect(draft.tier).toBe('T2');
    expect(row).toMatchObject({ action: 'records.update', label: 'PAN card: Status', oldValue: 'pending', newValue: 'approved', displayNew: 'Received and approved' });
    expect(row.target).toMatchObject({ entity: 'request', field: 'status', record: 'r-1' });
    expect(row.heldReason).toBeUndefined();
    // Nothing is written by the preview.
    expect(updateDocumentRequest).not.toHaveBeenCalled();

    // Accept: the changeset runs the action with the row's target and value.
    const accepted = updateInput.parse({ ...row.target, value: row.newValue });
    const result = await updateRecord.execute(actx, accepted);
    expect(result).toMatchObject({ ok: true, summary: "Set PAN card's status to Received and approved" });
    expect(updateDocumentRequest).toHaveBeenCalledWith(lead, 'r-1', { status: 'approved' });
  });

  it("updates a request's label through updateDocumentRequest", async () => {
    await updateRecord.execute(actx, updateInput.parse({ ...base, entity: 'request', record: 'r-2', field: 'label', value: 'Utility bill' }));
    expect(updateDocumentRequest).toHaveBeenCalledWith(lead, 'r-2', { label: 'Utility bill' });
  });

  it("updates a task's status, due date and notes through updateTask, only on this client's task", async () => {
    await updateRecord.execute(actx, updateInput.parse({ ...base, entity: 'task', record: 'collect pan', field: 'status', value: 'done' }));
    expect(updateTask).toHaveBeenLastCalledWith(lead, 't-1', { status: 'completed' });
    await updateRecord.execute(actx, updateInput.parse({ ...base, entity: 'task', record: 't-2', field: 'dueAt', value: '2026-12-20' }));
    expect(updateTask).toHaveBeenLastCalledWith(lead, 't-2', { dueAt: '2026-12-20' });
    await updateRecord.execute(actx, updateInput.parse({ ...base, entity: 'task', record: 'MOA', field: 'notes', value: 'Waiting on the directors' }));
    expect(updateTask).toHaveBeenLastCalledWith(lead, 't-2', { notes: 'Waiting on the directors' });
    expect(updateTask).not.toHaveBeenCalledWith(lead, 't-3', expect.anything());
  });

  it("updates a project's stage and health through updateEngagement", async () => {
    await updateRecord.execute(actx, updateInput.parse({ ...base, entity: 'project', field: 'stage', value: 'post-incorporation' }));
    expect(updateEngagement).toHaveBeenLastCalledWith(lead, WEBPT.id, { stage: 'Post-Incorporation' });
    await updateRecord.execute(actx, updateInput.parse({ ...base, entity: 'project', field: 'health', value: 'at risk' }));
    expect(updateEngagement).toHaveBeenLastCalledWith(lead, WEBPT.id, { health: 'at-risk' });
  });

  it('refuses any field off the allow-list at parsing', () => {
    for (const bad of [
      { entity: 'project', field: 'companyName', value: 'X' },
      { entity: 'project', field: 'managerId', value: 'u' },
      { entity: 'project', field: 'status', value: 'done' },
      { entity: 'task', field: 'assigneeId', record: 't-1', value: 'u' },
      { entity: 'task', field: 'stage', record: 't-1', value: 'Post-Incorporation' },
      { entity: 'request', field: 'dueAt', record: 'r-1', value: '2026-12-01' },
      { entity: 'client', field: 'status', value: 'x' },
      { entity: 'task', field: 'status', value: 'done' },
    ]) {
      expect(updateInput.safeParse({ ...base, ...bad }).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it('holds a value the field does not take, a value already set, and an unknown or ambiguous record', async () => {
    const held = async (input: Record<string, unknown>) => (await updateRecord.preview(actx, updateInput.parse({ ...base, ...input })))!.rows[0]!.heldReason;
    expect(await held({ entity: 'request', record: 'PAN', field: 'status', value: 'lost' })).toMatch(/not a status/);
    expect(await held({ entity: 'request', record: 'PAN', field: 'status', value: 'pending' })).toMatch(/already/);
    expect(await held({ entity: 'task', record: 't-1', field: 'dueAt', value: '31/12/2026' })).toMatch(/not a due date/);
    expect(await held({ entity: 'request', record: 'passport', field: 'status', value: 'received' })).toMatch(/No document request/);
    listDocumentRequests.mockResolvedValue([...requests(), { id: 'r-4', engagementId: WEBPT.id, taskId: '', label: 'PAN of director', status: 'pending', requestedBy: 'u' }]);
    expect(await held({ entity: 'request', record: 'PAN', field: 'status', value: 'received' })).toMatch(/More than one/);
    const result = await updateRecord.execute(actx, updateInput.parse({ ...base, entity: 'request', record: 'PAN', field: 'status', value: 'received' }));
    expect(result.ok).toBe(false);
    expect(updateDocumentRequest).not.toHaveBeenCalled();
  });

  it('refuses a project outside the person’s scope', async () => {
    getEngagementById.mockResolvedValue(null);
    const result = await updateRecord.execute(actx, updateInput.parse({ ...base, entity: 'project', field: 'health', value: 'overdue' }));
    expect(result).toMatchObject({ ok: false, error: 'This project is not available.' });
    expect(updateEngagement).not.toHaveBeenCalled();
  });

  it('undoes only while the value is still the one it set', async () => {
    const undo = { engagementId: WEBPT.id, entity: 'request', field: 'status', record: 'r-1', previous: 'pending', applied: 'approved' };
    listDocumentRequests.mockResolvedValue([{ ...requests()[0], status: 'approved' }]);
    expect(await updateRecord.undo!(actx, undo)).toMatchObject({ ok: true });
    expect(updateDocumentRequest).toHaveBeenCalledWith(lead, 'r-1', { status: 'pending' });
    updateDocumentRequest.mockClear();
    listDocumentRequests.mockResolvedValue([{ ...requests()[0], status: 'rejected' }]);
    expect(await updateRecord.undo!(actx, undo)).toMatchObject({ ok: false });
    expect(updateDocumentRequest).not.toHaveBeenCalled();
  });
});
