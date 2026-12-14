// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Per role: the link reads with the person's own login, exactly as the app's pages do (no chat
 * widening), and a client login gets only its own portal's areas and no staff or card tools. The
 * repositories are fakes that record the context they were called with; their own role checks are
 * covered by their own tests.
 */

const spy = <T,>(value: T) => vi.fn(async (..._args: unknown[]) => value);
const KESTREL = { dbId: '11111111-1111-4111-8111-111111111111', engagement: { id: 'kestrel', slug: 'kestrel', clientId: 'c1', companyName: 'Kestrel Foods Private Limited', stage: 'Incorporation' }, state: {} };
const DATA = { engagements: [KESTREL], filings: [], now: new Date('2026-12-14T10:00:00Z') };

const repo = {
  listDocuments: spy([{ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', engagementId: KESTREL.dbId, companyName: KESTREL.engagement.companyName, fileName: 'Bank statement.pdf', category: 'Bank', stepId: null, sharedWithClient: true, reviewStatus: 'approved', createdAt: '2026-12-10T00:00:00Z', sizeBytes: 100, uploadedByName: 'Asha', replacedAt: null }]),
  resolveVaultFile: spy(null),
  listEngagementNotes: spy([]),
  listStaffMessages: spy([]),
  listExpiryItems: spy([]),
  listMeetings: spy([]),
  listActivity: spy([]),
  listApprovalsInbox: spy([]),
  listBudgets: spy([]),
  listBatches: spy([]),
  listPersonalTodos: spy([]),
  listTasks: spy([]),
  listStaffPeople: spy([]),
  listEngagementLeads: spy([]),
  searchAskChunks: spy([]),
  listDocumentRequests: spy([]),
  listRegistrationFacts: spy({}),
  loadStaffData: vi.fn(async (..._args: unknown[]) => DATA),
};

vi.mock('server-only', () => ({}));
vi.mock('@/db/repositories/documents', () => ({ listDocuments: repo.listDocuments, resolveVaultFile: repo.resolveVaultFile }));
vi.mock('@/db/repositories/engagement-notes', () => ({ listEngagementNotes: repo.listEngagementNotes }));
vi.mock('@/db/repositories/client-messages', () => ({ listStaffMessages: repo.listStaffMessages }));
vi.mock('@/db/repositories/expiry-items', () => ({ listExpiryItems: repo.listExpiryItems }));
vi.mock('@/db/repositories/board-meetings/meetings', () => ({ listMeetings: repo.listMeetings }));
vi.mock('@/db/repositories/activity', () => ({ listActivity: repo.listActivity }));
vi.mock('@/db/repositories/approvals-inbox', () => ({ listApprovalsInbox: repo.listApprovalsInbox }));
vi.mock('@/db/repositories/budgets/budgets', () => ({ listBudgets: repo.listBudgets }));
vi.mock('@/db/repositories/labour-registers', () => ({ listBatches: repo.listBatches }));
vi.mock('@/db/repositories/tasks', () => ({ listPersonalTodos: repo.listPersonalTodos, listTasks: repo.listTasks }));
vi.mock('@/db/repositories/profiles', () => ({ listStaffPeople: repo.listStaffPeople }));
vi.mock('@/db/repositories/engagement-leads', () => ({ listEngagementLeads: repo.listEngagementLeads }));
vi.mock('@/db/repositories/ask-documents', () => ({ searchAskChunks: repo.searchAskChunks }));
vi.mock('@/db/repositories/document-requests', () => ({ listDocumentRequests: repo.listDocumentRequests }));
vi.mock('@/db/repositories/credentials/registrations', () => ({ listRegistrationFacts: repo.listRegistrationFacts }));
vi.mock('@/lib/ask/tools/staff-data', () => ({ loadStaffData: repo.loadStaffData }));
vi.mock('@/db/repositories/ask-changesets', () => ({ getAskChangesetSummary: vi.fn(), createAskChangeset: vi.fn() }));
vi.mock('@/db/repositories/actor-context', () => ({ systemActorContextByEmail: vi.fn() }));
vi.mock('@/db/repositories/audit-events', () => ({ recordAuditEvent: vi.fn(async () => undefined) }));
vi.mock('@/db/repositories/engagements', () => ({ listEngagements: vi.fn(async () => []) }));
vi.mock('@/lib/actions/registry', () => ({ getAction: vi.fn(async () => null) }));
vi.mock('@/lib/ask/agent/tools', () => ({ actionInputSchema: vi.fn(() => null) }));
vi.mock('@/lib/ask/config', () => ({ askFlags: () => ({ killedTiers: new Set() }) }));
vi.mock('@/lib/mcp-oauth/server', () => ({ linkContext: vi.fn() }));
vi.mock('@/storage/s3', () => ({ getObjectBuffer: vi.fn() }));
vi.mock('@/lib/ask/tools/connectors', () => ({ connectorTool: () => undefined }));
vi.mock('@/lib/ask/tools/connectors/sharepoint', () => ({ fileText: vi.fn() }));
vi.mock('@/lib/ask/tools/connectors/receivables', () => ({ readSheets: vi.fn(async () => []) }));
vi.mock('@/lib/ask/tools/my-day', () => ({ MY_DAY_TOOLS: {} }));
vi.mock('@/lib/ask/tools/staff-areas', () => ({ STAFF_AREA_TOOLS: {} }));

const { linkServerFor } = await import('./server-tools');

const config = (writes = false) => ({ off: false, keySource: 'env', serviceEmail: null, writes, ready: true, missing: [] }) as never;
const person = (role: string, extra: Record<string, unknown> = {}) => ({ userId: `u-${role}`, email: `${role}@sbc.test`, name: role, role, access: ['ask.view'], ...extra }) as never;

beforeEach(() => {
  for (const fn of Object.values(repo)) fn.mockClear();
});

describe('the link reads with the login, per role', () => {
  it.each([
    ['super_admin', {}],
    ['admin', {}],
    ['manager', {}],
    ['intern', { internId: 'L1' }],
    ['manager', { clientScope: ['e-1'] }],
  ])('a %s reads with their own context, never widened to the chat scope', async (role, extra) => {
    const ctx = person(role, extra);
    const server = await linkServerFor(ctx, 'oauth', config());
    await server.call('queryRecords', { entity: 'documents' });
    await server.call('searchVcfo', { query: 'bank statement' });
    expect(repo.loadStaffData).toHaveBeenCalledWith(ctx, expect.any(Date));
    for (const call of repo.listDocuments.mock.calls) {
      expect(call[0]).toBe(ctx);
      expect((call[0] as { chat?: boolean }).chat).toBeUndefined();
    }
    expect(repo.listExpiryItems.mock.calls[0]![0]).toBe(ctx);
    expect(repo.searchAskChunks.mock.calls[0]![1]).toMatchObject({ persona: 'staff' });
  });

  it('a client gets only the full reads over its own portal, and no staff or card tools even with cards on', async () => {
    const ctx = person('client', { clientId: 'c1', access: [] });
    const server = await linkServerFor(ctx, 'oauth', config(true));
    const names = server.tools.map((t) => t.name).sort();
    expect(names).toEqual(['getClientProfile', 'listRegistrations', 'queryRecords', 'readDocument', 'searchVcfo']);
    const docs = await server.call('queryRecords', { entity: 'documents' });
    expect(JSON.parse(docs.text).rows[0]).toMatchObject({ fileName: 'Bank statement.pdf' });
    expect(repo.listDocuments.mock.calls[0]![0]).toBe(ctx);
  });

  it("a client never reaches the firm's internal areas", async () => {
    const ctx = person('client', { clientId: 'c1', access: [] });
    const server = await linkServerFor(ctx, 'oauth', config());
    for (const entity of ['notes', 'messages', 'activity', 'tasks', 'steps', 'receivables', 'people', 'todos', 'labourRegisters']) {
      const out = await server.call('queryRecords', { entity });
      expect(out.isError || /cannot query/i.test(out.text)).toBe(true);
    }
    const search = await server.call('searchVcfo', { query: 'bank' });
    expect(JSON.parse(search.text).areas.map((a: { area: string }) => a.area)).toEqual(['documents']);
    await server.call('getClientProfile', { client: 'Kestrel' });
    expect(repo.listEngagementNotes).not.toHaveBeenCalled();
    expect(repo.listStaffMessages).not.toHaveBeenCalled();
    expect(repo.listActivity).not.toHaveBeenCalled();
    expect(repo.listTasks).not.toHaveBeenCalled();
    expect(repo.listStaffPeople).not.toHaveBeenCalled();
    expect(repo.searchAskChunks.mock.calls[0]![1]).toMatchObject({ persona: 'client' });
  });

  it('reads a document only through the scoped resolver, so a file the login cannot see is refused', async () => {
    const ctx = person('client', { clientId: 'c1', access: [] });
    const server = await linkServerFor(ctx, 'oauth', config());
    const out = await server.call('readDocument', { documentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' });
    expect(repo.resolveVaultFile).toHaveBeenCalledWith(ctx, { documentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' });
    expect(JSON.parse(out.text).error).toMatch(/No document with that id is visible/);
  });
});
