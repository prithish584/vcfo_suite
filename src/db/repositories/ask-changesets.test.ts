import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

/** Cross-tenant rules for review cards: who reads one, and that a summary never holds a raw value. */

const owner: AuthContext = { userId: 'lead-a', email: 'a@x.test', name: 'A', role: 'intern' };
const otherLead: AuthContext = { userId: 'lead-b', email: 'b@x.test', name: 'B', role: 'intern' };
const manager: AuthContext = { userId: 'mgr', email: 'm@x.test', name: 'M', role: 'manager' };
const client: AuthContext = { userId: 'cli', email: 'c@x.test', name: 'C', role: 'client' };
const developer: AuthContext = { userId: 'dev', email: 'd@x.test', name: 'D', role: 'developer' };

let changesets: unknown[] = [];
let rows: unknown[] = [];
const select = vi.fn(() => {
  let table = 'cs';
  const chain: Record<string, unknown> = {
    from: (t: { __name?: string }) => {
      table = t.__name ?? 'cs';
      return chain;
    },
    where: () => chain,
    orderBy: () => chain,
    limit: () => chain,
    for: () => chain,
    then: (res: (v: unknown) => unknown) => Promise.resolve(table === 'rows' ? rows : changesets).then(res),
  };
  return chain;
});
// A transaction sees the same tables; its updates are recorded so a test can read what changed.
const updates: Array<Record<string, unknown>> = [];
const inserted: unknown[] = [];
const tx = {
  select: () => select(),
  insert: () => ({ values: async (v: unknown) => void inserted.push(v) }),
  update: () => ({ set: (patch: Record<string, unknown>) => ({ where: async () => void updates.push(patch) }) }),
};
const transaction = vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx));
vi.mock('@/db/client', () => ({ db: { select: () => select(), transaction: (fn: (t: typeof tx) => Promise<unknown>) => transaction(fn) } }));
vi.mock('@/db/schema-ask', () => ({
  askChangesets: { __name: 'cs', id: {}, status: {}, contentHash: {}, expiresAt: {} },
  askChangesetRows: { __name: 'rows', changesetId: {}, ordinal: {}, id: {} },
}));
vi.mock('drizzle-orm', async (load) => ({ ...(await load<object>()), eq: () => ({}), and: () => ({}), asc: () => ({}), gt: () => ({}), inArray: () => ({}), max: () => ({}) }));
const access = vi.fn();
vi.mock('@/db/repositories/engagements', () => ({ assertEngagementAccess: (...a: unknown[]) => access(...a) }));

const { appendAskChangesetRows, getAskChangesetForDecision, getAskChangesetSummary, updateAskChangesetRows } = await import('./ask-changesets');
const { AskForbiddenError } = await import('@/lib/ask/access');

const reachable = { ok: true, dbId: 'eng-a', row: { companyName: 'Acme' } };
const unreachable = { ok: false, dbId: 'eng-a', forbidden: true };

beforeEach(() => {
  vi.clearAllMocks();
  updates.length = 0;
  inserted.length = 0;
  changesets = [{ id: 'cs', profileId: 'lead-a', engagementId: 'eng-a', status: 'proposed' }];
  rows = [{ id: 'r', target: { stepId: 'pre-15' }, oldValue: 'OLDPAN', newValue: 'NEWPAN', undoData: { previous: 'OLDPAN' }, displayOld: 'XXXX', displayNew: 'XXXX' }];
  access.mockResolvedValue(reachable);
});

describe('getAskChangesetForDecision', () => {
  it('gives the person it was prepared for their card', async () => {
    expect(await getAskChangesetForDecision(owner, 'cs')).toMatchObject({ owner: true, manager: false, viewerId: 'lead-a' });
  });

  it('gives a numeric-looking checklist answer back as its text', async () => {
    // The JSONB value is parsed twice on the way out, so "1500000" arrives as the number 1500000.
    rows = [{ id: 'r', action: 'checklist.setResponse', target: { stepId: 'pre-1' }, oldValue: 0, newValue: 1500000 }, { id: 'v', action: 'labour.uploadSheet', target: {}, oldValue: null, newValue: 7 }];
    const found = await getAskChangesetForDecision(owner, 'cs');
    expect(found!.rows[0]).toMatchObject({ newValue: '1500000', oldValue: '0' });
    expect(found!.rows[1]).toMatchObject({ newValue: 7 });
  });

  it('hides a card from its owner once they lose the engagement', async () => {
    access.mockResolvedValue(unreachable);
    expect(await getAskChangesetForDecision(owner, 'cs')).toBeNull();
  });

  it('hides it from another lead on the same engagement', async () => {
    expect(await getAskChangesetForDecision(otherLead, 'cs')).toBeNull();
  });

  it('hides it from another client company\'s staff, whatever the id', async () => {
    access.mockResolvedValue(unreachable);
    expect(await getAskChangesetForDecision(otherLead, 'cs')).toBeNull();
    expect(await getAskChangesetForDecision(manager, 'cs')).toBeNull();
  });

  it('shows a manager only a card holding a row that needs a manager', async () => {
    expect(await getAskChangesetForDecision(manager, 'cs')).toBeNull();
    rows = [{ id: 'r', target: { stepId: 'pre-2', needsManager: true } }];
    expect(await getAskChangesetForDecision(manager, 'cs')).toMatchObject({ owner: false, manager: true });
  });

  it('never shows a client a staff card, and refuses a developer before any query', async () => {
    expect(await getAskChangesetForDecision(client, 'cs')).toBeNull();
    await expect(getAskChangesetForDecision(developer, 'cs')).rejects.toBeInstanceOf(AskForbiddenError);
    expect(select).toHaveBeenCalledTimes(2);
  });
});

describe('getAskChangesetSummary', () => {
  it('carries no raw value', async () => {
    const summary = await getAskChangesetSummary(owner, 'cs');
    const text = JSON.stringify(summary);
    expect(text).not.toContain('OLDPAN');
    expect(text).not.toContain('NEWPAN');
    expect(summary!.rows[0]).toMatchObject({ displayOld: 'XXXX', displayNew: 'XXXX' });
  });
});

describe('writes', () => {
  it('refuse access read for someone else', async () => {
    const found = (await getAskChangesetForDecision(owner, 'cs'))!;
    await expect(updateAskChangesetRows(otherLead, found, [])).rejects.toBeInstanceOf(AskForbiddenError);
  });
});

describe('a card for many clients (engagementId null)', () => {
  const draft = (engagementId: string) => ({
    action: 'tasks.create',
    target: { engagementId },
    label: 'Task',
    oldValue: null,
    newValue: 'Collect the NOC',
    displayOld: '',
    displayNew: 'Collect the NOC',
    sensitive: false,
    source: null,
    checks: [],
  });

  it('is read by the person it was prepared for only, with no client check and no manager reach', async () => {
    changesets = [{ id: 'cs', profileId: 'lead-a', engagementId: null, status: 'proposed' }];
    rows = [{ id: 'r', target: { engagementId: 'eng-a', needsManager: true } }];
    expect(await getAskChangesetForDecision(owner, 'cs')).toMatchObject({ owner: true, manager: false, companyName: '' });
    expect(await getAskChangesetForDecision(manager, 'cs')).toBeNull();
    expect(access).not.toHaveBeenCalled();
  });

  it('becomes a many-client card when an agent batch adds a row for another client', async () => {
    changesets = [{ id: 'cs', engagementId: 'eng-a' }];
    access.mockResolvedValue({ ok: true, dbId: 'eng-b', row: { companyName: 'Beta' } });
    expect(await appendAskChangesetRows(owner, 'cs', [draft('eng-b')], new Date(), { engagementId: 'eng-b' })).toBe(true);
    expect(updates.at(-1)).toMatchObject({ engagementId: null });
  });

  it('keeps its one client when the new row is for the same client', async () => {
    changesets = [{ id: 'cs', engagementId: 'eng-a' }];
    expect(await appendAskChangesetRows(owner, 'cs', [draft('eng-a')], new Date(), { engagementId: 'eng-a' })).toBe(true);
    expect(updates.at(-1)).not.toHaveProperty('engagementId');
  });

  it('adds nothing for a client outside the person\'s scope', async () => {
    access.mockResolvedValue(unreachable);
    expect(await appendAskChangesetRows(owner, 'cs', [draft('eng-x')], new Date(), { engagementId: 'eng-x' })).toBe(false);
    expect(transaction).not.toHaveBeenCalled();
  });
});
