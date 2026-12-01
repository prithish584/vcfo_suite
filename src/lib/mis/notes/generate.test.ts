import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LlmProvider, LlmRequest } from '@/lib/ask/provider';
import type { MisSnapshot } from '../model';
import type { Signal } from './signals';

vi.mock('server-only', () => ({}));
const todayTotal = vi.fn();
const recordUsage = vi.fn();
vi.mock('@/db/repositories/ask-usage', () => ({
  systemTodayTokenTotal: (...a: unknown[]) => todayTotal(...a),
  systemRecordAskUsage: (...a: unknown[]) => recordUsage(...a),
}));

const { setAskProviderForTests } = await import('@/lib/ask/provider');
const { generateCfoNotes, MisNotesError, pickSignals } = await import('./generate');

const snapshot = {
  statement: {
    revenue: 1000000, direct: 600000, grossContribution: 400000, directOverheads: 50000, corporateOverheads: 100000, unallocatedOverheads: 0,
    ebitda: 250000, ebitdaPct: 0.25, otherIncome: 0, depreciation: 0, interest: 0, pbt: 250000, tax: 0, pat: 250000, cashClosing: 5000000, heads: [], unmapped: [],
    lines: [
      { serviceLineId: 'ta', code: 'TA', name: 'TA', revenue: 800000, direct: 400000, directOverheads: 0, allocatedOverheads: 0, ebitda: 400000, ebitdaPct: 0.5 },
      { serviceLineId: 'ws', code: 'Workspace', name: 'Workspace', revenue: 200000, direct: 250000, directOverheads: 0, allocatedOverheads: 0, ebitda: -50000, ebitdaPct: -0.25 },
    ],
  },
  salary: { employees: 2, gross: 300000, hours: 300, billableHours: 250, unallocated: 0, customers: [{ customer: 'Northwind Traders', kind: 'customer', hours: 250, cost: 250000, byLine: {} }], byLine: {} },
  checks: [],
  notes: [],
} as unknown as MisSnapshot;

function fakeProvider(reply: (req: LlmRequest) => string) {
  const calls: LlmRequest[] = [];
  const provider: LlmProvider = {
    name: 'fake',
    async complete(req) {
      calls.push(req);
      return { model: 'fake-model', content: [{ type: 'text', text: reply(req), citations: null }] as never, stopReason: 'end_turn', usage: { inputTokens: 1200, outputTokens: 300, cacheReadTokens: 0, cacheWriteTokens: 0 } };
    },
  };
  return { provider, calls };
}
const sent = (req: LlmRequest) => JSON.stringify(req.messages);

beforeEach(() => {
  vi.clearAllMocks();
  todayTotal.mockResolvedValue(0);
  recordUsage.mockResolvedValue(undefined);
  delete process.env.ASK_KILL_PATHS;
});
afterEach(() => setAskProviderForTests(undefined));

describe('generateCfoNotes', () => {
  it('returns null with no model, with the path switched off, or with the day’s budget spent', async () => {
    setAskProviderForTests(null);
    expect(await generateCfoNotes(snapshot, null)).toBeNull();
    const { provider, calls } = fakeProvider(() => '{"notes":[]}');
    setAskProviderForTests(provider);
    process.env.ASK_KILL_PATHS = 'mis_notes';
    expect(await generateCfoNotes(snapshot, null)).toBeNull();
    delete process.env.ASK_KILL_PATHS;
    todayTotal.mockResolvedValue(10_000_000_000);
    expect(await generateCfoNotes(snapshot, null)).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('number-checks each note, keeps only signals it was sent, and records the spend on mis_notes', async () => {
    const { provider } = fakeProvider(() =>
      JSON.stringify({
        notes: [
          { category: 'margin', flag: 'needs_decision', text: 'Workspace lost ₹0.5 L on revenue of ₹2.0 L (-25%).', signals: ['loss.Workspace', 'made.up'] },
          { category: 'margin', flag: 'info', text: 'EBITDA was ₹2.5 L, a margin of 31%.', signals: ['summary'] },
        ],
      }),
    );
    setAskProviderForTests(provider);
    const out = await generateCfoNotes(snapshot, null);
    expect(out!.notes).toEqual([
      expect.objectContaining({ flag: 'needs_decision', numberCheck: 'ok', signalIds: ['loss.Workspace'], unmatched: [] }),
      expect.objectContaining({ numberCheck: 'failed', unmatched: ['31%'] }),
    ]);
    expect(out!.promptVersion).toBe('mis-notes-1');
    expect(recordUsage).toHaveBeenCalledWith('mis_notes', [expect.objectContaining({ calls: 1, usage: expect.objectContaining({ inputTokens: 1200 }) })], expect.any(Date));
  });

  it('never sends a customer name to the model, and restores it in the notes', async () => {
    const { provider, calls } = fakeProvider((req) => {
      const token = /\[CLIENT_\d+\]/.exec(sent(req))![0];
      return JSON.stringify({ notes: [{ category: 'customers', flag: 'info', text: `${token} took 250 h this month.`, signals: [] }] });
    });
    setAskProviderForTests(provider);
    const out = await generateCfoNotes(snapshot, null, { tone: 'plain', count: 3, focus: ['customers'] });
    expect(sent(calls[0])).not.toContain('Northwind');
    expect(out!.notes[0]).toMatchObject({ text: 'Northwind Traders took 250 h this month.', numberCheck: 'ok' });
  });

  it('stops at the number of notes asked for, and fails on a reply that is not JSON', async () => {
    const many = { notes: Array.from({ length: 6 }, () => ({ category: 'other', flag: 'info', text: 'A steady month.', signals: [] })) };
    setAskProviderForTests(fakeProvider(() => JSON.stringify(many)).provider);
    expect((await generateCfoNotes(snapshot, null, { tone: 'board', count: 2, focus: [] }))!.notes).toHaveLength(2);
    setAskProviderForTests(fakeProvider(() => 'Sorry').provider);
    await expect(generateCfoNotes(snapshot, null)).rejects.toBeInstanceOf(MisNotesError);
    expect(recordUsage).toHaveBeenCalledTimes(2);
  });
});

describe('pickSignals', () => {
  it('puts the focus categories first', () => {
    const signals: Signal[] = [
      { id: 'a', category: 'margin', weight: 100, facts: [], hint: '' },
      { id: 'b', category: 'cash', weight: 50, facts: [], hint: '' },
    ];
    expect(pickSignals(signals, { tone: 'plain', count: 3, focus: ['cash'] }).map((s) => s.id)).toEqual(['b', 'a']);
  });
});
