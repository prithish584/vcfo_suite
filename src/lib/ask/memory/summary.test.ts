import { beforeEach, describe, expect, it, vi } from 'vitest';

const forSummary = vi.fn();
const setSummary = vi.fn();
vi.mock('@/db/repositories/ask-conversations', () => ({
  systemGetConversationForSummary: (...a: unknown[]) => forSummary(...a),
  systemSetConversationSummary: (...a: unknown[]) => setSummary(...a),
}));
vi.mock('@/db/repositories/ask-usage', () => ({ systemRecordAskUsage: vi.fn(async () => undefined) }));
const complete = vi.fn();
let provider: unknown = { complete: (...a: unknown[]) => complete(...a) };
vi.mock('@/lib/ask/provider', () => ({ getAskProvider: async () => provider }));

const { summariseConversation, summaryDue } = await import('./summary');

const at = (n: number) => new Date(Date.UTC(2026, 10, 29, 10, n));

beforeEach(() => {
  vi.clearAllMocks();
  provider = { complete: (...a: unknown[]) => complete(...a) };
  complete.mockResolvedValue({ model: 'm', content: [{ type: 'text', text: 'Working on Kestrel GST registration.' }], stopReason: 'end_turn', usage: {} });
});

describe('summaryDue', () => {
  it('waits until some turns are no longer sent, then checks every few turns', () => {
    expect(summaryDue(6)).toBe(false);
    expect(summaryDue(8)).toBe(false);
    expect(summaryDue(12)).toBe(true);
    expect(summaryDue(13)).toBe(true);
    expect(summaryDue(14)).toBe(false);
  });
});

describe('summariseConversation', () => {
  it('adds the new turns to the notes so far and records how far it read', async () => {
    forSummary.mockResolvedValue({
      summary: 'Asked about DIR-3 KYC.',
      turns: [
        { sender: 'user', text: 'Now register Kestrel for GST. PAN ABCDE1234F', createdAt: at(1) },
        { sender: 'assistant', text: 'Here is the checklist.', createdAt: at(2) },
      ],
    });
    await expect(summariseConversation('conv-1')).resolves.toBe('written');
    const sent = complete.mock.calls[0]![0].messages[0].content as string;
    expect(sent).toContain('Notes so far:\nAsked about DIR-3 KYC.');
    expect(sent).toContain('Person: Now register Kestrel for GST.');
    expect(sent).not.toContain('ABCDE1234F');
    expect(setSummary).toHaveBeenCalledWith('conv-1', 'Working on Kestrel GST registration.', at(2));
  });

  it('spends nothing when there is nothing new', async () => {
    forSummary.mockResolvedValue({ summary: 'x', turns: [] });
    await expect(summariseConversation('conv-1')).resolves.toBe('nothing_new');
    expect(complete).not.toHaveBeenCalled();
  });

  it('leaves the summary alone when no model is configured', async () => {
    provider = null;
    forSummary.mockResolvedValue({ summary: null, turns: [{ sender: 'user', text: 'hello', createdAt: at(1) }] });
    await expect(summariseConversation('conv-1')).resolves.toBe('no_model');
    expect(setSummary).not.toHaveBeenCalled();
  });
});
