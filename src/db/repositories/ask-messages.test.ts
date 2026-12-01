import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';

import type { AuthContext } from '@/auth/guards';

/**
 * listRecentAskMessages gives the agent the last few turns of the caller's own chat.
 * The ownership check runs first (through getAskConversation), the rows come back
 * oldest first, and identity numbers are masked before they leave the repository.
 */

const selectQueue: unknown[][] = [];
const wheres: SQL[] = [];
const limits: number[] = [];

vi.mock('@/db/client', () => ({
  db: {
    select: () => {
      const rows = selectQueue.shift() ?? [];
      const chain = {
        from: () => chain,
        innerJoin: () => chain,
        where: (w: SQL) => (wheres.push(w), chain),
        orderBy: () => chain,
        limit: (n: number) => (limits.push(n), chain),
        then: (resolve: (v: unknown[]) => unknown) => resolve(rows),
      };
      return chain;
    },
  },
}));

vi.mock('@/db/repositories/engagements', () => ({ assertEngagementAccess: vi.fn() }));

const { listRecentAskMessages } = await import('@/db/repositories/ask-messages');

const dialect = new PgDialect();
const ctx = (userId: string, role: AuthContext['role'] = 'admin'): AuthContext => ({ userId, email: `${userId}@x.test`, name: userId, role });
const owner = ctx('user-owner');
const other = ctx('user-other', 'intern');

function at(minute: number): Date {
  return new Date(Date.UTC(2026, 11, 1, 10, minute));
}

beforeEach(() => {
  selectQueue.length = 0;
  wheres.length = 0;
  limits.length = 0;
});

describe('listRecentAskMessages', () => {
  it('returns the last six messages oldest first', async () => {
    // The query reads newest first with a limit; the repository turns that back into chat order.
    const newestFirst = [6, 5, 4, 3, 2, 1].map((n) => ({
      sender: n % 2 ? 'user' : 'assistant',
      text: `turn ${n}`,
      createdAt: at(n),
    }));
    selectQueue.push([{ id: 'conv-1', profileId: owner.userId }], newestFirst);
    const turns = await listRecentAskMessages(owner, 'conv-1', 6);
    expect(turns.map((t) => t.text)).toEqual(['turn 1', 'turn 2', 'turn 3', 'turn 4', 'turn 5', 'turn 6']);
    expect(turns[0]).toEqual({ sender: 'user', text: 'turn 1', createdAt: at(1) });
    expect(limits).toContain(6);
  });

  it('masks a PAN in a stored turn', async () => {
    selectQueue.push(
      [{ id: 'conv-1', profileId: owner.userId }],
      [{ sender: 'user', text: 'PAN of the director is ABCDE1234F', createdAt: at(1) }],
    );
    const [turn] = await listRecentAskMessages(owner, 'conv-1', 6);
    expect(turn!.text).not.toContain('ABCDE1234F');
    expect(turn!.text).toContain('234F');
  });

  it("refuses another user's conversation and reads no messages", async () => {
    selectQueue.push([], [{ sender: 'user', text: 'secret', createdAt: at(1) }]);
    await expect(listRecentAskMessages(other, 'conv-of-owner', 6)).resolves.toEqual([]);
    // Only the ownership query ran, and it was keyed on the caller.
    expect(wheres).toHaveLength(1);
    const params = dialect.sqlToQuery(wheres[0]!).params;
    expect(params).toContain(other.userId);
    expect(params).not.toContain(owner.userId);
  });

  it('caps the count and treats a bad count as none', async () => {
    selectQueue.push([{ id: 'conv-1', profileId: owner.userId }], []);
    await listRecentAskMessages(owner, 'conv-1', 500);
    expect(limits).toContain(20);
    await expect(listRecentAskMessages(owner, 'conv-1', 0)).resolves.toEqual([]);
  });
});
