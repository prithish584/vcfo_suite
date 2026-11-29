import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';

import type { AuthContext } from '@/auth/guards';

/**
 * Scope rules for what Ask VCFO remembers (Path A, enforced here and not in Postgres):
 *   - a person's own row is saved approved and only they read or delete it,
 *   - a shared row is saved proposed, and only a firm admin lists, approves or switches it,
 *   - a project row needs access to the project, to save it and to read it into a prompt,
 *   - a client keeps personal preferences only and reads no staff rule.
 */

const assertEngagementAccess = vi.fn();
let lastWhere: SQL | undefined;
let inserted: Record<string, unknown> | null = null;
let patched: Record<string, unknown> | null = null;
let selectRows: unknown[] = [];
let evalCases: Record<string, unknown>[] = [];

const selectChain = () => {
  const chain: Record<string, unknown> = {
    from: () => chain,
    innerJoin: () => chain,
    leftJoin: () => chain,
    where: (w: SQL) => {
      lastWhere = w;
      return chain;
    },
    orderBy: () => chain,
    limit: () => Promise.resolve(selectRows),
    then: (res: (v: unknown) => unknown) => Promise.resolve(selectRows).then(res),
  };
  return chain;
};

vi.mock('@/db/client', () => ({
  db: {
    select: () => selectChain(),
    insert: (table: { __name?: string }) => ({
      values: (v: Record<string, unknown>) => {
        if (table.__name === 'cases') {
          evalCases.push(v);
          return Promise.resolve();
        }
        inserted = v;
        return { onConflictDoUpdate: () => ({ returning: () => Promise.resolve([{ id: 'mem-1', status: v.status }]) }) };
      },
    }),
    update: () => ({
      set: (v: Record<string, unknown>) => {
        patched = v;
        return {
          where: (w: SQL) => {
            lastWhere = w;
            return { returning: () => Promise.resolve([{ id: 'mem-1', ...v }]) };
          },
        };
      },
    }),
    delete: () => ({
      where: (w: SQL) => {
        lastWhere = w;
        return { returning: () => Promise.resolve([{ id: 'mem-1' }]) };
      },
    }),
  },
}));
vi.mock('@/db/schema-ask', async (load) => {
  const real = await load<typeof import('@/db/schema-ask')>();
  return { ...real, askEvalCases: Object.assign(real.askEvalCases, { __name: 'cases' }) };
});
vi.mock('@/db/repositories/engagements', () => ({ assertEngagementAccess: (...a: unknown[]) => assertEngagementAccess(...a) }));

const repo = await import('./ask-memories');
const { AskForbiddenError } = await import('@/lib/ask/access');

const dialect = new PgDialect();
const params = (): unknown[] => (lastWhere ? dialect.sqlToQuery(lastWhere).params : []);
const ctx = (role: AuthContext['role'], userId: string): AuthContext => ({ userId, email: `${userId}@x.test`, name: userId, role });
const lead = ctx('intern', 'lead-a');
const admin = ctx('admin', 'admin-1');
const client = ctx('client', 'client-1');
const developer = ctx('developer', 'dev-1');
const draft = { kind: 'rule' as const, key: 'k', value: { text: 'Say lakh.' }, source: 'chat' as const };

beforeEach(() => {
  vi.clearAllMocks();
  lastWhere = undefined;
  inserted = null;
  patched = null;
  selectRows = [];
  evalCases = [];
  assertEngagementAccess.mockResolvedValue({ ok: true, dbId: 'eng-a', row: {} });
});

describe('proposeMemory', () => {
  it('saves a personal row approved, against the caller', async () => {
    const out = await repo.proposeMemory(lead, { ...draft, kind: 'preference', scope: 'me' });
    expect(out).toEqual({ id: 'mem-1', status: 'approved' });
    expect(inserted).toMatchObject({ profileId: 'lead-a', engagementId: null, agentId: null, createdById: 'lead-a' });
  });

  it('saves a firm row proposed, with no owner', async () => {
    const out = await repo.proposeMemory(lead, { ...draft, scope: 'firm' });
    expect(out?.status).toBe('proposed');
    expect(inserted).toMatchObject({ profileId: null, engagementId: null });
  });

  it('saves a project row against the approved project id', async () => {
    await repo.proposeMemory(lead, { ...draft, scope: 'project', engagementId: 'kestrel-slug' });
    expect(assertEngagementAccess).toHaveBeenCalledWith(lead, 'kestrel-slug');
    expect(inserted).toMatchObject({ profileId: null, engagementId: 'eng-a', status: 'proposed' });
  });

  it('refuses a project the person cannot reach', async () => {
    assertEngagementAccess.mockResolvedValue({ ok: false, dbId: 'eng-b', forbidden: true });
    await expect(repo.proposeMemory(lead, { ...draft, scope: 'project', engagementId: 'eng-b' })).rejects.toBeInstanceOf(AskForbiddenError);
    expect(inserted).toBeNull();
  });

  it('lets a client keep a preference and nothing wider', async () => {
    await expect(repo.proposeMemory(client, { ...draft, scope: 'firm' })).rejects.toBeInstanceOf(AskForbiddenError);
    await expect(repo.proposeMemory(client, { ...draft, kind: 'preference', scope: 'me' })).resolves.toMatchObject({ status: 'approved' });
  });

  it('refuses a developer', async () => {
    await expect(repo.proposeMemory(developer, { ...draft, scope: 'me' })).rejects.toBeInstanceOf(AskForbiddenError);
  });
});

describe('review', () => {
  it('is for firm admins only', async () => {
    await expect(repo.listSharedMemories(lead, 'proposed')).rejects.toBeInstanceOf(AskForbiddenError);
    await expect(repo.decideMemory(ctx('manager', 'm'), 'mem-1', { decision: 'approve' })).rejects.toBeInstanceOf(AskForbiddenError);
    await expect(repo.setMemoryEnabled(lead, 'mem-1', false)).rejects.toBeInstanceOf(AskForbiddenError);
    await expect(repo.listSharedMemories(admin, 'proposed')).resolves.toEqual([]);
  });

  it('approves, records the reviewer and stores the regression case', async () => {
    await repo.decideMemory(admin, 'mem-1', { decision: 'approve', evalCase: { question: 'When is GSTR-1 due?', expect: 'The 11th.' } });
    expect(patched).toMatchObject({ status: 'approved', reviewedById: 'admin-1' });
    expect(evalCases).toEqual([expect.objectContaining({ memoryId: 'mem-1', question: 'When is GSTR-1 due?', expect: 'The 11th.' })]);
  });

  it('stores no regression case on a rejection', async () => {
    await repo.decideMemory(admin, 'mem-1', { decision: 'reject', evalCase: { question: 'q', expect: 'e' } });
    expect(patched).toMatchObject({ status: 'rejected' });
    expect(evalCases).toEqual([]);
  });

  it('widens a project row to the firm when asked', async () => {
    await repo.decideMemory(admin, 'mem-1', { decision: 'approve', scope: 'firm' });
    expect(patched).toMatchObject({ engagementId: null, agentId: null });
  });
});

describe('own rows', () => {
  it('lists and deletes only the caller’s rows', async () => {
    await repo.listMyMemories(lead);
    expect(params()).toContain('lead-a');
    await repo.deleteMyMemory(lead, 'mem-9');
    expect(params()).toEqual(expect.arrayContaining(['mem-9', 'lead-a']));
  });
});

describe('listMemoriesForPrompt', () => {
  it('reads the person, the firm and a reachable project', async () => {
    selectRows = [
      { id: '1', kind: 'rule', profileId: null, engagementId: null, agentId: null, value: { text: 'Firm rule.' } },
      { id: '2', kind: 'preference', profileId: 'lead-a', engagementId: null, agentId: null, value: { text: 'Mine.' } },
      { id: '3', kind: 'fact', profileId: null, engagementId: 'eng-a', agentId: null, value: { text: 'Project note.' } },
    ];
    const rows = await repo.listMemoriesForPrompt(lead, { engagementId: 'eng-a' });
    expect(rows.map((r) => r.scope)).toEqual(['firm', 'me', 'project']);
    expect(params()).toEqual(expect.arrayContaining(['approved', 'lead-a', 'eng-a']));
  });

  it('leaves a project out when the person cannot reach it', async () => {
    assertEngagementAccess.mockResolvedValue({ ok: false, dbId: 'eng-b', forbidden: true });
    await repo.listMemoriesForPrompt(lead, { engagementId: 'eng-b' });
    expect(params()).not.toContain('eng-b');
  });

  it('gives a client their own rows and no staff rule', async () => {
    await repo.listMemoriesForPrompt(client, { engagementId: 'eng-a' });
    expect(params()).toContain('client-1');
    expect(params()).not.toContain('eng-a');
  });

  it('drops a row with no text', async () => {
    selectRows = [{ id: '1', kind: 'rule', profileId: null, engagementId: null, agentId: null, value: {} }];
    await expect(repo.listMemoriesForPrompt(lead)).resolves.toEqual([]);
  });
});

describe('specialist playbooks (agent rows)', () => {
  it('saves an agent row proposed, against a catalog task only', async () => {
    await expect(repo.proposeMemory(lead, { ...draft, scope: 'agent', agentId: 'gstr-3b', source: 'agent' })).resolves.toEqual({ id: 'mem-1', status: 'proposed' });
    expect(inserted).toMatchObject({ profileId: null, engagementId: null, agentId: 'gstr-3b', status: 'proposed', source: 'agent' });
    inserted = null;
    await expect(repo.proposeMemory(lead, { ...draft, scope: 'agent', agentId: 'made-up' })).resolves.toBeNull();
    await expect(repo.proposeMemory(lead, { ...draft, scope: 'agent' })).resolves.toBeNull();
    expect(inserted).toBeNull();
  });

  it('reads an agent playbook only when the run works as that agent', async () => {
    await repo.listMemoriesForPrompt(lead, {});
    expect(params()).not.toContain('gstr-3b');
    await repo.listMemoriesForPrompt(lead, { agentId: 'gstr-3b' });
    expect(params()).toContain('gstr-3b');
  });

  it('never hands one agent another agent’s rule', async () => {
    selectRows = [
      { id: '1', kind: 'rule', profileId: null, engagementId: null, agentId: 'gstr-3b', value: { text: 'GSTR-3B rule.' } },
      { id: '2', kind: 'rule', profileId: null, engagementId: null, agentId: 'gstr-1', value: { text: 'GSTR-1 rule.' } },
      { id: '3', kind: 'rule', profileId: null, engagementId: null, agentId: null, value: { text: 'Firm rule.' } },
    ];
    const asThreeB = await repo.listMemoriesForPrompt(lead, { agentId: 'gstr-3b' });
    expect(asThreeB.map((r) => r.text)).toEqual(['GSTR-3B rule.', 'Firm rule.']);
    expect(asThreeB[0]!.scope).toBe('agent');
    const plain = await repo.listMemoriesForPrompt(lead);
    expect(plain.map((r) => r.text)).toEqual(['Firm rule.']);
  });

  it('gives a client no agent rule', async () => {
    selectRows = [{ id: '1', kind: 'rule', profileId: null, engagementId: null, agentId: 'gstr-3b', value: { text: 'GSTR-3B rule.' } }];
    await expect(repo.listMemoriesForPrompt(client, { agentId: 'gstr-3b' })).resolves.toEqual([]);
    expect(params()).not.toContain('gstr-3b');
  });

  it('lists one agent’s rows for the Teach page, with the agent’s name', async () => {
    selectRows = [{ memory: { id: 'm', kind: 'rule', profileId: null, engagementId: null, agentId: 'gstr-3b', status: 'approved', enabled: true, source: 'agent', value: { text: 'Rule.' }, createdAt: new Date() }, companyName: null }];
    const rows = await repo.listSharedMemories(admin, 'approved', { agentId: 'gstr-3b' });
    expect(params()).toContain('gstr-3b');
    expect(rows[0]).toMatchObject({ scope: 'agent', agentId: 'gstr-3b', agentName: 'GSTR-3B Agent' });
  });

  it('lets a firm admin add a rule to one playbook, approved and marked as by hand', async () => {
    await expect(repo.addAgentRule(lead, { agentId: 'gstr-3b', key: 'k', value: { text: 'Rule.' } })).rejects.toBeInstanceOf(AskForbiddenError);
    await expect(repo.addAgentRule(admin, { agentId: 'made-up', key: 'k', value: { text: 'Rule.' } })).resolves.toBeNull();
    await expect(repo.addAgentRule(admin, { agentId: 'gstr-3b', key: 'k', value: { text: 'Rule.' } })).resolves.toMatchObject({ id: 'mem-1' });
    expect(inserted).toMatchObject({ agentId: 'gstr-3b', profileId: null, engagementId: null, status: 'approved', source: 'manual', reviewedById: 'admin-1' });
  });

  it('widens an agent row to the firm when asked', async () => {
    await repo.decideMemory(admin, 'mem-1', { decision: 'approve', scope: 'firm' });
    expect(patched).toMatchObject({ agentId: null, engagementId: null });
  });
});
