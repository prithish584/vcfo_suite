import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

const requireAsk = vi.fn();
vi.mock('@/lib/ask/route-guard', () => ({ requireAsk: () => requireAsk() }));

const listFeedbackForReview = vi.fn();
const getFeedbackForReview = vi.fn();
const setFeedbackReview = vi.fn();
vi.mock('@/db/repositories/ask-feedback', () => ({
  listFeedbackForReview: (...a: unknown[]) => listFeedbackForReview(...a),
  getFeedbackForReview: (...a: unknown[]) => getFeedbackForReview(...a),
  setFeedbackReview: (...a: unknown[]) => setFeedbackReview(...a),
}));
const proposeMemory = vi.fn();
const decideMemory = vi.fn();
vi.mock('@/db/repositories/ask-memories', () => ({
  proposeMemory: (...a: unknown[]) => proposeMemory(...a),
  decideMemory: (...a: unknown[]) => decideMemory(...a),
}));

const { GET, POST, PATCH } = await import('../../../../app/api/ask/admin/feedback/route');

const ctx = (role: AuthContext['role']): AuthContext => ({ userId: `u-${role}`, email: 'x@x.test', name: role, role });
const as = (role: AuthContext['role']) => requireAsk.mockResolvedValue({ ok: true, ctx: ctx(role) });
const json = (method: string, body: unknown) =>
  new Request('http://localhost/api/ask/admin/feedback', { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

const ID = '11111111-1111-4111-8111-111111111111';
const vote = (over: Record<string, unknown> = {}) => ({
  id: ID,
  vote: 'down',
  question: 'When is GSTR-3B due?',
  answer: 'On the 25th.',
  reason: 'It is the 20th for monthly filers',
  audience: 'staff',
  engagementId: null,
  companyName: null,
  reviewStatus: 'open',
  memoryId: null,
  messageId: null,
  createdAt: new Date(),
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  setFeedbackReview.mockResolvedValue(true);
});

describe('GET /api/ask/admin/feedback', () => {
  it('refuses anyone but a firm admin', async () => {
    for (const role of ['manager', 'intern', 'client'] as const) {
      as(role);
      expect((await GET(new Request('http://localhost/api/ask/admin/feedback'))).status).toBe(403);
    }
    expect(listFeedbackForReview).not.toHaveBeenCalled();
  });

  it('lists the open thumbs down by default', async () => {
    as('admin');
    listFeedbackForReview.mockResolvedValue([]);
    const res = await GET(new Request('http://localhost/api/ask/admin/feedback'));
    expect(res.status).toBe(200);
    expect(listFeedbackForReview).toHaveBeenCalledWith(expect.objectContaining({ role: 'admin' }), 'down', 'open');
  });
});

describe('POST /api/ask/admin/feedback (make a rule)', () => {
  it('proposes and approves a firm rule, with its test case, and marks the vote ruled', async () => {
    as('admin');
    getFeedbackForReview.mockResolvedValue(vote());
    proposeMemory.mockResolvedValue({ id: 'm1', status: 'proposed' });
    decideMemory.mockResolvedValue({ id: 'm1' });
    const res = await POST(json('POST', { id: ID, text: 'GSTR-3B is due on the 20th for monthly filers.', expect: 'the 20th' }));
    expect(res.status).toBe(200);
    expect(proposeMemory).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ scope: 'firm', source: 'vote', engagementId: null }));
    expect(decideMemory).toHaveBeenCalledWith(expect.anything(), 'm1', expect.objectContaining({ decision: 'approve', evalCase: expect.objectContaining({ question: 'When is GSTR-3B due?', expect: 'the 20th' }) }));
    expect(setFeedbackReview).toHaveBeenCalledWith(expect.anything(), ID, 'ruled', 'm1');
  });

  it('keeps a project vote on its project unless the admin widens it', async () => {
    as('admin');
    getFeedbackForReview.mockResolvedValue(vote({ engagementId: 'e1' }));
    proposeMemory.mockResolvedValue({ id: 'm2', status: 'proposed' });
    decideMemory.mockResolvedValue({ id: 'm2' });
    await POST(json('POST', { id: ID, text: 'This client files quarterly.' }));
    expect(proposeMemory).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ scope: 'project', engagementId: 'e1' }));
    expect(decideMemory).toHaveBeenCalledWith(expect.anything(), 'm2', expect.objectContaining({ evalCase: undefined }));
  });

  it('approves the rule the reason already proposed, in the admin words', async () => {
    as('admin');
    getFeedbackForReview.mockResolvedValue(vote({ memoryId: 'm9' }));
    decideMemory.mockResolvedValue({ id: 'm9' });
    await POST(json('POST', { id: ID, text: 'Give the due date first.' }));
    expect(proposeMemory).not.toHaveBeenCalled();
    expect(decideMemory).toHaveBeenCalledWith(expect.anything(), 'm9', expect.objectContaining({ decision: 'approve', key: expect.any(String), value: expect.objectContaining({ text: 'Give the due date first.' }) }));
  });

  it('refuses a rule with an identity number, and an up vote', async () => {
    as('admin');
    getFeedbackForReview.mockResolvedValue(vote());
    expect((await POST(json('POST', { id: ID, text: 'The PAN is ABCDE1234F' }))).status).toBe(400);
    getFeedbackForReview.mockResolvedValue(vote({ vote: 'up' }));
    expect((await POST(json('POST', { id: ID, text: 'A fine rule sentence.' }))).status).toBe(404);
    expect(proposeMemory).not.toHaveBeenCalled();
  });

  it('leaves out the answer as context when it holds an identity number', async () => {
    as('admin');
    getFeedbackForReview.mockResolvedValue(vote({ answer: 'The director DIN is 01234567 and PAN ABCDE1234F.' }));
    proposeMemory.mockResolvedValue({ id: 'm3', status: 'proposed' });
    decideMemory.mockResolvedValue({ id: 'm3' });
    expect((await POST(json('POST', { id: ID, text: 'Never show a director identity number in chat.' }))).status).toBe(200);
    const value = proposeMemory.mock.calls[0]![1].value as { wrong?: string };
    expect(value.wrong).toBeUndefined();
  });
});

describe('PATCH /api/ask/admin/feedback', () => {
  it('dismisses a vote, firm admins only', async () => {
    as('manager');
    expect((await PATCH(json('PATCH', { id: ID, status: 'dismissed' }))).status).toBe(403);
    as('super_admin');
    expect((await PATCH(json('PATCH', { id: ID, status: 'dismissed' }))).status).toBe(200);
    expect(setFeedbackReview).toHaveBeenCalledWith(expect.objectContaining({ role: 'super_admin' }), ID, 'dismissed');
  });
});
