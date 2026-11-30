import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

vi.mock('server-only', () => ({}));
vi.mock('@/db/client', async () => (await import('./test-db')).dbModule);

const repo = await import('./index');
const { calls, resetDb, state } = await import('./test-db');

const BOOK = '11111111-1111-4111-8111-111111111111';
const NOTE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ctx = (role: AuthContext['role']): AuthContext => ({ userId: `user-${role}`, email: 'x', name: 'X', role });
const book = (managerUserId: string) => ({ id: BOOK, orgName: 'Acme', managerUserId, engagementId: null, currency: 'INR', firstMonth: null, settings: {}, createdBy: null, createdAt: new Date(), updatedAt: new Date() });
const note = (over: object = {}) => ({ id: NOTE, monthId: 'm1', category: 'margin', flag: 'info', text: 'Draft', source: 'ai', status: 'draft', numberCheck: 'ok', ...over });

beforeEach(() => resetDb());

describe('updateNote', () => {
  it('accepts an AI draft whose numbers were all found', async () => {
    state.results = [[note()], [{ bookId: BOOK }], [book('user-manager')], [note({ status: 'accepted' })]];
    await repo.updateNote(ctx('manager'), NOTE, { action: 'accept' });
    expect(calls.find((c) => c.op === 'update')!.set).toMatchObject({ status: 'accepted', acceptedBy: 'user-manager' });
  });

  it('refuses to accept an AI draft with an unchecked number until it is edited', async () => {
    state.results = [[note({ numberCheck: 'failed' })], [{ bookId: BOOK }], [book('user-manager')]];
    await expect(repo.updateNote(ctx('manager'), NOTE, { action: 'accept' })).rejects.toMatchObject({ status: 409, code: 'numbers_unchecked' });
    expect(calls.some((c) => c.op === 'update')).toBe(false);
  });

  it('an edit makes the note the person’s own words and clears the number check', async () => {
    state.results = [[note({ numberCheck: 'failed' })], [{ bookId: BOOK }], [book('user-manager')], [note()]];
    await repo.updateNote(ctx('manager'), NOTE, { action: 'edit', text: '  Workspace   lost money. ', flag: 'needs_decision' });
    expect(calls.find((c) => c.op === 'update')!.set).toMatchObject({ text: 'Workspace lost money.', flag: 'needs_decision', source: 'ai_edited', numberCheck: null });
  });

  it("a note in someone else's book reads as not found", async () => {
    state.results = [[note()], [{ bookId: BOOK }], [book('someone-else')], []];
    await expect(repo.updateNote(ctx('manager'), NOTE, { action: 'drop' })).rejects.toMatchObject({ status: 404 });
  });
});

describe('createManualNote', () => {
  it('a hand-written note is accepted as written', async () => {
    state.results = [[book('user-manager')], [{ id: 'm1', bookId: BOOK, month: '2026-04-01' }], [{ top: 1 }], [note({ source: 'manual' })]];
    await repo.createManualNote(ctx('manager'), BOOK, '2026-04', { category: 'cash', flag: 'info', text: 'Cash is fine.' });
    expect(calls.find((c) => c.op === 'insert')!.values).toMatchObject({ source: 'manual', status: 'accepted', sort: 2, text: 'Cash is fine.' });
  });

  it('refuses an unknown category and empty text', async () => {
    state.results = [[book('user-manager')]];
    await expect(repo.createManualNote(ctx('manager'), BOOK, '2026-04', { category: 'weather' as never, flag: 'info', text: 'x' })).rejects.toMatchObject({ code: 'bad_note' });
    state.results = [[book('user-manager')]];
    await expect(repo.createManualNote(ctx('manager'), BOOK, '2026-04', { category: 'cash', flag: 'info', text: '  ' })).rejects.toMatchObject({ code: 'text_required' });
  });
});

describe('systemSaveDraftNotes', () => {
  it('replaces only AI drafts and appends the new ones after the kept notes', async () => {
    state.results = [[], [{ top: 4 }], []];
    await repo.systemSaveDraftNotes('m1', [{ category: 'margin', flag: 'needs_decision', text: 'A', signalIds: ['s1'], numberCheck: 'ok' }], { model: 'm', promptVersion: 'v1', createdBy: 'u' });
    expect(calls.map((c) => c.op)).toEqual(['delete', 'select', 'insert']);
    expect(calls[2].values).toEqual([expect.objectContaining({ source: 'ai', status: 'draft', sort: 5, signalIds: ['s1'], numberCheck: 'ok', model: 'm', promptVersion: 'v1' })]);
  });
});

describe('startNotesJob', () => {
  it('refuses a second run while one started less than five minutes ago', async () => {
    state.results = [[book('user-manager')], [{ id: 'm1', bookId: BOOK, month: '2026-04-01', notesJob: { status: 'running', startedAt: new Date().toISOString() } }]];
    await expect(repo.startNotesJob(ctx('manager'), BOOK, '2026-04')).rejects.toMatchObject({ code: 'notes_running' });
  });
});
