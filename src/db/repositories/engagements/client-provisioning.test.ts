import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuthContext } from '@/auth/guards';

/**
 * Who may create a client and project (item 2.3): admins and managers from the form, and a project
 * lead only when the call comes from an Ask VCFO card they accepted (`origin: 'ask_card'`). The lead
 * then leads the project, under the manager they report to.
 */

let selectRows: unknown[] = [];
/** What the next select returns; a test may answer its reads one by one. */
let selectNext: () => unknown[] = () => selectRows;
const insertValues: Record<string, unknown>[] = [];
const updateSets: Record<string, unknown>[] = [];

/** Chainable stub: every builder method returns a thenable resolving to `rows()`. */
function chain(rows: () => unknown[]): unknown {
  const self: Record<string, unknown> = {
    then: (resolve: (value: unknown[]) => unknown) => resolve(rows()),
  };
  for (const m of ['from', 'where', 'limit', 'orderBy', 'returning']) {
    self[m] = () => self;
  }
  return self;
}

vi.mock('server-only', () => ({}));

vi.mock('@/db/client', () => ({
  db: {
    select: () => chain(() => selectNext()),
    insert: () => ({
      values: (v: Record<string, unknown>) => {
        insertValues.push(v);
        return chain(() => [
          { id: 'eng-1', createdAt: new Date('2026-09-29'), internId: 'lead-1', ...v },
        ]);
      },
    }),
    update: () => ({
      set: (v: Record<string, unknown>) => {
        updateSets.push(v);
        return chain(() => [{ ...(selectRows[0] as object), ...v }]);
      },
    }),
    delete: () => chain(() => []),
  },
}));

const createClientProfile = vi.fn();
vi.mock('@/db/repositories/profiles', () => ({
  resolveInternScopingId: async (key: string) => key,
  createClientProfile: async (...a: unknown[]) => (createClientProfile(...a), {
    clientId: 'client-1',
    userId: 'client-user-1',
    email: 'c@example.com',
    name: 'Client',
  }),
}));

vi.mock('@/db/repositories/engagement-clients', () => ({
  ensureEngagementClientMember: async () => undefined,
  listClientMemberEngagementIds: async () => [],
}));
vi.mock('@/db/repositories/engagement-leads-membership', () => ({
  ensureEngagementLead: async () => undefined,
  listLeadIdsByEngagementIds: async () => new Map(),
  listLeadMemberEngagementIds: async () => [],
}));
vi.mock('@/db/repositories/engagement-managers-membership', () => ({
  ensureEngagementManager: async () => undefined,
  listManagerMemberEngagementIds: async () => [],
}));

const { createProjectWithClient } = await import('@/db/repositories/engagements');
const { mayCreateProject } = await import('@/lib/projects/create-project-scope');

const intern = { userId: 'u-lead', email: 'l@vcfo.local', name: 'Lena', role: 'intern' } as AuthContext;
const client = { userId: 'u-client', email: 'c@vcfo.local', name: 'C', role: 'client' } as AuthContext;
const input = { companyName: 'WebPT India Private Limited', companyType: 'foreign', clientEmail: 'ops@webpt.com', clientPassword: 'one-time-secret' };

beforeEach(() => {
  selectRows = [];
  selectNext = () => selectRows;
  insertValues.length = 0;
  updateSets.length = 0;
  createClientProfile.mockClear();
});

describe('mayCreateProject', () => {
  it('admits admins and managers anywhere, a lead only from a card, and never a client', () => {
    for (const role of ['super_admin', 'admin', 'manager']) expect(mayCreateProject(role)).toBe(true);
    expect(mayCreateProject('intern')).toBe(false);
    expect(mayCreateProject('intern', 'form')).toBe(false);
    expect(mayCreateProject('intern', 'ask_card')).toBe(true);
    expect(mayCreateProject('client', 'ask_card')).toBe(false);
    expect(mayCreateProject('developer', 'ask_card')).toBe(false);
  });
});

describe('createProjectWithClient for a project lead', () => {
  it('refuses a lead without the card origin, before any write', async () => {
    await expect(createProjectWithClient(intern, input)).rejects.toThrow('Only admins or managers may create projects');
    expect(createClientProfile).not.toHaveBeenCalled();
    expect(insertValues).toHaveLength(0);
  });

  it('refuses a client even with the card origin', async () => {
    await expect(createProjectWithClient(client, input, { origin: 'ask_card' })).rejects.toThrow();
    expect(insertValues).toHaveLength(0);
  });

  it('admits a lead from an accepted card: they lead it, under the manager they report to', async () => {
    // The first read is the lead's own profile; the slug check after it finds no clash.
    let reads = 0;
    selectRows = [{ reportsTo: '22222222-2222-4222-8222-222222222222' }];
    selectNext = () => (reads++ === 0 ? selectRows : []);
    const res = await createProjectWithClient(intern, input, { origin: 'ask_card' });
    expect(createClientProfile.mock.calls[0]![2]).toEqual({ origin: 'ask_card' });
    expect(insertValues[0]).toMatchObject({ internId: 'u-lead', managerId: '22222222-2222-4222-8222-222222222222', adminId: null, companyName: 'WebPT India Private Limited' });
    expect(res.clientUserId).toBe('client-user-1');
  });

  it('refuses a lead with no manager to report to', async () => {
    selectRows = [];
    await expect(createProjectWithClient(intern, input, { origin: 'ask_card' })).rejects.toThrow('managerId is required');
  });
});
