import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const repo = { systemNotesContext: vi.fn(), systemSaveDraftNotes: vi.fn(), systemSetNotesJob: vi.fn() };
vi.mock('@/db/repositories/mis', () => repo);
const generate = vi.fn();
vi.mock('./generate', () => ({ DEFAULT_NOTES_OPTIONS: { tone: 'plain', count: 4, focus: [] }, generateCfoNotes: (...a: unknown[]) => generate(...a) }));
const send = vi.fn();
vi.mock('@/jobs/client', () => ({ inngest: { send: (...a: unknown[]) => send(...a) } }));

const { queueMisNotes, runMisNotes, MIS_NOTES_EVENT } = await import('./run');
const data = { bookId: 'b1', monthId: 'm1', month: '2026-04', requestedBy: 'u1' };
const statuses = () => repo.systemSetNotesJob.mock.calls.map((c) => (c[1] as { status: string; error?: string }).status + (c[1].error ? `:${c[1].error}` : ''));

beforeEach(() => {
  vi.clearAllMocks();
  repo.systemNotesContext.mockResolvedValue({ now: { statement: {} }, previous: null });
  repo.systemSetNotesJob.mockResolvedValue(undefined);
  repo.systemSaveDraftNotes.mockResolvedValue(undefined);
});

describe('runMisNotes', () => {
  it('saves the drafts with their number check and marks the run done', async () => {
    generate.mockResolvedValue({ notes: [{ category: 'margin', flag: 'info', text: 'x', signalIds: ['summary'], numberCheck: 'failed', unmatched: ['21%'] }], model: 'm', promptVersion: 'mis-notes-1' });
    expect(await runMisNotes(data)).toEqual({ notes: 1 });
    expect(repo.systemSaveDraftNotes).toHaveBeenCalledWith('m1', [{ category: 'margin', flag: 'info', text: 'x', signalIds: ['summary'], numberCheck: 'failed' }], { model: 'm', promptVersion: 'mis-notes-1', createdBy: 'u1' });
    expect(statuses()).toEqual(['running', 'done']);
  });

  it('marks the run failed with ai_unavailable when there is no model, and with the error when it throws', async () => {
    generate.mockResolvedValue(null);
    expect(await runMisNotes(data)).toEqual({ error: 'ai_unavailable' });
    generate.mockRejectedValue(new Error('The model returned no notes'));
    await runMisNotes(data);
    expect(statuses()).toEqual(['running', 'failed:ai_unavailable', 'running', 'failed:The model returned no notes']);
    expect(repo.systemSaveDraftNotes).not.toHaveBeenCalled();
  });
});

describe('queueMisNotes', () => {
  it('sends the event, and runs inline when Inngest is not reachable', async () => {
    send.mockResolvedValue({ ids: ['e1'] });
    expect(await queueMisNotes(data)).toBe('queued');
    expect(send).toHaveBeenCalledWith({ name: MIS_NOTES_EVENT, data });
    send.mockRejectedValue(new Error('no inngest'));
    generate.mockResolvedValue({ notes: [], model: 'm', promptVersion: 'p' });
    expect(await queueMisNotes(data)).toBe('inline');
    await vi.waitFor(() => expect(statuses()).toContain('done'));
  });
});
