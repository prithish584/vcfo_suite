import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

/**
 * `fill.start` (item 2.4): preparing makes a card and starts nothing; applying fills from this chat's
 * card for that client when there is one (`startFill`), and otherwise reads the client's folder first
 * (`startFetchThenFill`), because its files are missing.
 */

const getEngagementById = vi.fn();
const findOpenFillCardDetails = vi.fn();
const startFill = vi.fn();
const startFetchThenFill = vi.fn();
class FillRefused extends Error {}
vi.mock('@/db/repositories/engagements', () => ({
  getEngagementById: (...a: unknown[]) => getEngagementById(...a),
  checklistStateFromRow: () => ({}),
}));
vi.mock('@/db/repositories/ask-changesets', () => ({ findOpenFillCardDetails: (...a: unknown[]) => findOpenFillCardDetails(...a) }));
vi.mock('@/db/repositories/ask-attachments', () => ({ getOwnAskAttachments: vi.fn() }));
vi.mock('@/db/repositories/engagement-recipients', () => ({ resolveEngagementRecipients: vi.fn() }));
vi.mock('@/storage/s3', () => ({ getObjectBuffer: vi.fn() }));
vi.mock('@/lib/ask/fill/run', () => ({
  FillRefused,
  startFill: (...a: unknown[]) => startFill(...a),
  fillStartedLine: (started: { view: { companyName: string } }) => `I am filling ${started.view.companyName} (Auto) in the background.`,
}));
vi.mock('@/lib/ask/fill/after-fetch', () => ({ startFetchThenFill: (...a: unknown[]) => startFetchThenFill(...a) }));

const { fillStartAction: action } = await import('./start');

const lead: AuthContext = { userId: 'u-lead', email: 'l@x.test', name: 'Lena', role: 'intern' };
const ENG = '11111111-1111-4111-8111-111111111111';
const actx = (conversationId: string | null = 'conv-1') => ({ auth: lead, engagementId: null, conversationId, runId: 'run-1', now: new Date('2026-12-01T10:00:00Z'), via: 'ask' as const });
const input = (raw: Record<string, unknown> = {}) => action.input.parse({ engagementId: ENG, ...raw });

beforeEach(() => {
  vi.clearAllMocks();
  getEngagementById.mockResolvedValue({ id: ENG, slug: 'bonterra', companyName: 'Bonterra Private Limited' });
  findOpenFillCardDetails.mockResolvedValue(null);
  startFill.mockResolvedValue({ runId: 'fill-1', mode: 'auto', view: { companyName: 'Bonterra Private Limited' } });
  startFetchThenFill.mockResolvedValue({ line: 'There was no card in this chat yet, so I am reading Bonterra first.', runId: 'drop-1' });
});

describe('fill.start', () => {
  it('is a T1 action for every staff role, Accept edits (manual) unless asked', () => {
    expect(action.tier).toBe('T1');
    expect(action.roles).toEqual(expect.arrayContaining(['super_admin', 'admin', 'manager', 'intern']));
    expect(input().mode).toBe('manual');
  });

  it('prepares a card for the client and starts nothing', async () => {
    const draft = await action.preview(actx(), input());
    expect(draft).toMatchObject({ tier: 'T2', engagementId: ENG, title: 'Fill Bonterra Private Limited' });
    expect(draft!.rows[0]).toMatchObject({ action: 'fill.start', target: { engagementId: ENG, mode: 'manual' }, newValue: 'manual' });
    expect(draft!.rows[0]!.displayNew).toMatch(/never submitted/);
    expect(startFill).not.toHaveBeenCalled();
    expect(startFetchThenFill).not.toHaveBeenCalled();
  });

  it('reads the folder first when the files are missing (no card for this client in the chat)', async () => {
    const out = await action.execute(actx(), input());
    expect(out).toMatchObject({ ok: true, summary: expect.stringContaining('Nothing is filled yet') });
    expect(startFill).not.toHaveBeenCalled();
    const [ctx, args] = startFetchThenFill.mock.calls[0]!;
    expect(ctx).toBe(lead);
    expect(args).toMatchObject({ conversationId: 'conv-1', mode: 'manual', implied: true, scope: null, pagePath: '/projects/bonterra' });
    expect(args.message).toContain('Bonterra Private Limited');
  });

  it('reads the folder first when the chat\'s card is for another client', async () => {
    findOpenFillCardDetails.mockResolvedValue({ id: 'card-other', engagementId: '22222222-2222-4222-8222-222222222222', createdAt: new Date() });
    await action.execute(actx(), input());
    expect(startFetchThenFill).toHaveBeenCalledTimes(1);
    expect(startFill).not.toHaveBeenCalled();
  });

  it('fills from the chat\'s card when it holds this client\'s values', async () => {
    findOpenFillCardDetails.mockResolvedValue({ id: 'card-1', engagementId: ENG, createdAt: new Date() });
    const out = await action.execute(actx(), input({ mode: 'manual' }));
    expect(out).toEqual({ ok: true, summary: 'I am filling Bonterra Private Limited (Auto) in the background.' });
    expect(startFill).toHaveBeenCalledWith(lead, { changesetId: 'card-1', mode: 'manual', conversationId: 'conv-1', everything: true });
    expect(startFetchThenFill).not.toHaveBeenCalled();
  });

  it('says why when the fill is refused or the folder cannot be read', async () => {
    findOpenFillCardDetails.mockResolvedValue({ id: 'card-1', engagementId: ENG, createdAt: new Date() });
    startFill.mockRejectedValueOnce(new FillRefused('This card has no checklist values to fill.'));
    expect(await action.execute(actx(), input())).toEqual({ ok: false, error: 'This card has no checklist values to fill.' });
    findOpenFillCardDetails.mockResolvedValue(null);
    startFetchThenFill.mockResolvedValueOnce({ line: 'SharePoint is not connected. Nothing was filled.' });
    expect(await action.execute(actx(), input())).toEqual({ ok: false, error: 'SharePoint is not connected. Nothing was filled.' });
  });

  it('refuses a client outside the person\'s scope', async () => {
    getEngagementById.mockResolvedValue(null);
    const draft = await action.preview(actx(), input());
    expect(draft!.rows[0]!.heldReason).toBe('This project is not available.');
    expect(await action.execute(actx(), input())).toMatchObject({ ok: false });
    expect(startFetchThenFill).not.toHaveBeenCalled();
  });
});
