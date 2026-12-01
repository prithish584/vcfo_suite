import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { AuthContext } from '@/auth/guards';
import type { AnyAction } from '@/lib/actions/types';

const proposeMemory = vi.fn();
const listMemoriesForPrompt = vi.fn();
const createAskChangeset = vi.fn();
const appendAskChangesetRows = vi.fn();
const lockAskRun = vi.fn();
const actionsForRole = vi.fn();
vi.mock('@/db/repositories/ask-memories', () => ({
  proposeMemory: (...a: unknown[]) => proposeMemory(...a),
  listMemoriesForPrompt: (...a: unknown[]) => listMemoriesForPrompt(...a),
}));
vi.mock('@/db/repositories/ask-changesets', () => ({
  createAskChangeset: (...a: unknown[]) => createAskChangeset(...a),
  appendAskChangesetRows: (...a: unknown[]) => appendAskChangesetRows(...a),
}));
vi.mock('@/db/repositories/ask-runs', () => ({ lockAskRun: (...a: unknown[]) => lockAskRun(...a) }));
vi.mock('@/db/repositories/engagements', () => ({
  listEngagements: async () => [
    { id: '11111111-1111-4111-8111-111111111111', slug: 'routeware', companyName: 'Routeware Private Limited', deletedAt: null },
    { id: '22222222-2222-4222-8222-222222222222', slug: 'trial', companyName: 'Trial Private Ltd', deletedAt: null },
  ],
}));
const getAction = vi.fn();
vi.mock('@/lib/actions/registry', () => ({ actionsForRole: (...a: unknown[]) => actionsForRole(...a), getAction: (name: string) => getAction(name) }));
// Zoho MCP (ask-general 4.7): a fake listing; a real call would reach Zoho, so it must never happen from a write tool.
const listZohoMcpTools = vi.fn();
const callZohoMcpTool = vi.fn();
vi.mock('@/lib/ask/tools/mcp/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ask/tools/mcp/client')>()),
  listZohoMcpTools: (...a: unknown[]) => listZohoMcpTools(...a),
  callZohoMcpTool: (...a: unknown[]) => callZohoMcpTool(...a),
}));
vi.mock('@/lib/ask/tools/staff', () => ({
  STAFF_TOOLS: { listWaitingOnClient: { definition: { name: 'listWaitingOnClient', input_schema: { type: 'object' } }, run: async () => ({ count: 1 }) } },
}));
vi.mock('@/lib/ask/tools/staff-areas', () => ({ STAFF_AREA_TOOLS: {} }));
vi.mock('@/lib/ask/tools/my-day', () => ({ MY_DAY_TOOLS: {} }));

const { buildAgentTools, actionToolName } = await import('./tools');
const { actions: mcpActions } = await import('@/lib/actions/mcp');

const lead: AuthContext = { userId: 'u-lead', email: 'l@x.test', name: 'Lead', role: 'intern' };
const client: AuthContext = { userId: 'u-c', email: 'c@x.test', name: 'C', role: 'client' };
const ROUTEWARE = '11111111-1111-4111-8111-111111111111';

const task: AnyAction = {
  name: 'tasks.create',
  description: 'Create a task.',
  input: z.object({ engagementId: z.string().min(1), value: z.string().min(2) }),
  tier: 'T2',
  roles: ['intern'],
  preview: vi.fn(async (_a, input: { engagementId: string; value: string }) => ({
    title: 'New task',
    tier: 'T2' as const,
    engagementId: input.engagementId,
    rows: [{ action: 'tasks.create', target: { engagementId: input.engagementId }, label: 'Task', oldValue: null, newValue: input.value, displayOld: '', displayNew: input.value, checks: [], heldReason: null, sensitive: false, source: { kind: 'message' } }],
  })) as never,
  execute: vi.fn(),
};
const legal: AnyAction = { ...task, name: 'filing.submit', tier: 'T4', preview: vi.fn(), execute: vi.fn() };
const draftEmail: AnyAction = {
  ...task,
  name: 'reminders.draftEmail',
  tier: 'T1',
  preview: vi.fn(),
  execute: vi.fn(async () => ({ ok: true as const, summary: 'Saved the draft' })),
};
const fetch: AnyAction = { ...task, name: 'sharepoint.fetch', tier: 'T1', input: z.object({ engagementId: z.string().min(1) }), execute: vi.fn(async () => ({ ok: true as const, summary: 'Reading the SharePoint folder for Routeware' })) };
const startAgent: AnyAction = { ...task, name: 'agents.start' };
const cancelAgent: AnyAction = {
  ...task,
  name: 'agents.cancel',
  input: z.object({ runId: z.string() }),
  preview: vi.fn(async () => null),
};

const deps = (ctx: AuthContext, engagementId: string | null = null, agentId: string | null = null) => ({
  ctx,
  runId: 'run-1',
  conversationId: 'conv-1',
  engagementId,
  agentId,
  now: new Date('2026-11-29T10:00:00Z'),
  approvalHours: 24,
  loadStaff: async () => ({ engagements: [], filings: [], now: new Date() }) as never,
});

beforeEach(() => {
  vi.clearAllMocks();
  actionsForRole.mockResolvedValue([task, legal, draftEmail, fetch, startAgent, cancelAgent]);
  getAction.mockImplementation(async (name: string) => mcpActions.find((a) => a.name === name) ?? null);
  listZohoMcpTools.mockResolvedValue([]);
  createAskChangeset.mockResolvedValue('33333333-3333-4333-8333-333333333333');
  appendAskChangesetRows.mockResolvedValue(true);
  proposeMemory.mockResolvedValue({ id: 'm1', status: 'proposed' });
  listMemoriesForPrompt.mockResolvedValue([
    { id: 'a', kind: 'rule', scope: 'firm', text: 'Always attach the NOC with the address proof.' },
    { id: 'b', kind: 'rule', scope: 'firm', text: 'Board resolutions are signed in blue ink.' },
  ]);
});

const byName = async (ctx: AuthContext, name: string, engagementId: string | null = null, agentId: string | null = null) =>
  (await buildAgentTools(deps(ctx, engagementId, agentId))).find((t) => t.definition.name === name)!;

describe('buildAgentTools', () => {
  it('builds read, action and memory tools from what exists, filtered by role and tier in code', async () => {
    const names = (await buildAgentTools(deps(lead))).map((t) => t.definition.name);
    expect(names).toContain('listWaitingOnClient');
    expect(names).toContain(actionToolName('tasks.create'));
    expect(names).toContain(actionToolName('reminders.draftEmail'));
    expect(names).toEqual(expect.arrayContaining(['memory_search', 'memory_propose']));
    // T4 is never offered.
    expect(names).not.toContain(actionToolName('filing.submit'));
    expect(names.every((n) => /^[a-zA-Z0-9_-]{1,64}$/.test(n))).toBe(true);
  });

  it('offers the SharePoint fetch and the agent controls to staff, and still never T4', async () => {
    for (const role of ['super_admin', 'admin', 'manager', 'intern'] as const) {
      const names = (await buildAgentTools(deps({ ...lead, role }))).map((t) => t.definition.name);
      expect(names).toEqual(expect.arrayContaining(['do_sharepoint_fetch', 'do_agents_start', 'do_agents_cancel']));
      expect(names).not.toContain('do_filing_submit');
    }
  });

  it('runs the SharePoint fetch now (T1), and puts an agent start on a card', async () => {
    const fetched = await (await byName(lead, 'do_sharepoint_fetch')).run({ engagementId: 'Routeware' });
    expect(fetched).toEqual({ content: 'Reading the SharePoint folder for Routeware' });
    expect(vi.mocked(fetch.execute).mock.calls[0]![1]).toEqual({ engagementId: ROUTEWARE });
    const started = await (await byName(lead, 'do_agents_start')).run({ engagementId: 'routeware', value: 'gstr-3b' });
    expect(started.approval?.changesetId).toBeTruthy();
    expect(vi.mocked(startAgent.execute)).not.toHaveBeenCalled();
  });

  it('never lets a run stop itself', async () => {
    const own = await (await byName(lead, 'do_agents_cancel')).run({ runId: 'ask:run-1' });
    expect(own.isError).toBe(true);
    expect(cancelAgent.preview).not.toHaveBeenCalled();
  });

  it('adds the connector reads, less checkGstin, and the mail reads only behind their flag', async () => {
    vi.stubEnv('OUTLOOK_MAIL_READ_ENABLED', '');
    const names = (await buildAgentTools(deps(lead))).map((t) => t.definition.name);
    expect(names).toEqual(expect.arrayContaining(['listReceivablesOutstanding', 'listZohoInvoices', 'getTallyLedgers', 'searchClientFolder', 'listGstNotices', 'getBoardMeeting']));
    expect(names).not.toContain('checkGstin');
    expect(names).not.toContain('searchMyMail');
    vi.stubEnv('OUTLOOK_MAIL_READ_ENABLED', 'true');
    expect((await buildAgentTools(deps(lead))).map((t) => t.definition.name)).toContain('searchMyMail');
    vi.unstubAllEnvs();
  });

  it('gives a client no tools at all', async () => {
    expect(await buildAgentTools(deps(client))).toEqual([]);
    expect(actionsForRole).not.toHaveBeenCalled();
  });

  it('turns a T2 action into a card for approval and never executes it', async () => {
    const tool = await byName(lead, 'do_tasks_create');
    const out = await tool.run({ engagementId: 'Routeware', value: 'Collect the NOC' });
    expect(out.approval?.changesetId).toBe('33333333-3333-4333-8333-333333333333');
    expect(task.execute).not.toHaveBeenCalled();
    const [, saved] = createAskChangeset.mock.calls[0]!;
    expect(saved.runId).toBe('run-1');
    // The card expires with the run's approval window.
    expect(saved.expiresAt.toISOString()).toBe('2026-11-30T10:00:00.000Z');
  });

  it('lets one run prepare changes for two clients, each checked against the person\'s own scope', async () => {
    const tool = await byName(lead, 'do_tasks_create', ROUTEWARE);
    expect((await tool.run({ engagementId: 'routeware', value: 'Collect the NOC' })).approval).toBeTruthy();
    expect((await tool.run({ engagementId: 'trial', value: 'Collect the NOC' })).approval).toBeTruthy();
    expect(createAskChangeset.mock.calls.map(([, saved]) => saved.draft.engagementId)).toEqual([ROUTEWARE, '22222222-2222-4222-8222-222222222222']);
    // A client outside the person's scope is still refused, and nothing is prepared for it.
    const out = await tool.run({ engagementId: 'Someone Else Pvt Ltd', value: 'Collect the NOC' });
    expect(out.isError).toBe(true);
    expect(createAskChangeset).toHaveBeenCalledTimes(2);
    // The run is not locked to the first client any more.
    expect(lockAskRun).not.toHaveBeenCalled();
  });

  it('puts one turn\'s record changes for many clients on one card, and starts a new card the next turn', async () => {
    const TRIAL = '22222222-2222-4222-8222-222222222222';
    const tool = await byName(lead, 'do_tasks_create');
    const first = await tool.run({ engagementId: 'routeware', value: 'Collect the NOC' }, { turn: 1 });
    const second = await tool.run({ engagementId: 'trial', value: 'Collect the NOC' }, { turn: 1 });
    expect(second.approval?.changesetId).toBe(first.approval?.changesetId);
    expect(createAskChangeset).toHaveBeenCalledTimes(1);
    // The second client's row joins the same card, names its own client, and the card's title counts it.
    const [, cardId, rows, , opts] = appendAskChangesetRows.mock.calls[0]!;
    expect(cardId).toBe(first.approval?.changesetId);
    expect(rows.map((r: { target: { engagementId: string } }) => r.target.engagementId)).toEqual([TRIAL]);
    expect(opts.engagementId).toBe(TRIAL);
    expect(opts.title()).toBe('New task, and 1 more change');

    createAskChangeset.mockResolvedValueOnce('44444444-4444-4444-8444-444444444444');
    const later = await tool.run({ engagementId: 'trial', value: 'File the form' }, { turn: 2 });
    expect(later.approval?.changesetId).toBe('44444444-4444-4444-8444-444444444444');
    expect(appendAskChangesetRows).toHaveBeenCalledTimes(1);
  });

  it('makes a new card when the batch card can no longer take rows', async () => {
    const tool = await byName(lead, 'do_tasks_create');
    await tool.run({ engagementId: 'routeware', value: 'Collect the NOC' }, { turn: 1 });
    appendAskChangesetRows.mockResolvedValueOnce(false);
    await tool.run({ engagementId: 'trial', value: 'Collect the NOC' }, { turn: 1 });
    expect(createAskChangeset).toHaveBeenCalledTimes(2);
  });

  it('stamps the card\'s client on a row that does not name one', async () => {
    const preview = vi.mocked(task.preview);
    preview.mockImplementationOnce((async (_a: unknown, input: { engagementId: string; value: string }) => ({
      title: 'New task',
      tier: 'T2' as const,
      engagementId: input.engagementId,
      rows: [{ action: 'tasks.create', target: {}, label: 'Task', oldValue: null, newValue: input.value, displayOld: '', displayNew: input.value, checks: [], sensitive: false, source: { kind: 'message' as const } }],
    })) as never);
    await (await byName(lead, 'do_tasks_create')).run({ engagementId: 'routeware', value: 'Collect the NOC' }, { turn: 1 });
    expect(createAskChangeset.mock.calls[0]![1].draft.rows[0].target).toEqual({ engagementId: ROUTEWARE });
  });

  it('returns the schema errors to the model instead of guessing', async () => {
    const tool = await byName(lead, 'do_tasks_create');
    const out = await tool.run({ engagementId: 'routeware' });
    expect(out.isError).toBe(true);
    expect(out.content).toContain('value');
  });

  it('runs a T1 draft at once', async () => {
    const tool = await byName(lead, 'do_reminders_draftEmail');
    const out = await tool.run({ engagementId: 'routeware', value: 'Hello' });
    expect(out).toEqual({ content: 'Saved the draft' });
  });
});

describe('memory tools', () => {
  it('memory_search returns only what the repository gives (approved rows the person may read)', async () => {
    const tool = await byName(lead, 'memory_search', ROUTEWARE);
    const out = JSON.parse((await tool.run({ query: 'NOC' })).content);
    expect(out.rows).toEqual([{ scope: 'firm', text: 'Always attach the NOC with the address proof.' }]);
    expect(listMemoriesForPrompt).toHaveBeenCalledWith(lead, { engagementId: ROUTEWARE });
  });

  it('memory_propose never writes an approved row: only firm or project, whatever the model asks', async () => {
    const tool = await byName(lead, 'memory_propose', ROUTEWARE);
    for (const scope of ['me', 'firm', 'project', 'approved', undefined]) {
      await tool.run({ text: 'Always ask for the rent agreement with the NOC.', scope, status: 'approved' });
    }
    expect(proposeMemory).toHaveBeenCalledTimes(5);
    for (const [, input] of proposeMemory.mock.calls) {
      expect(['firm', 'project']).toContain(input.scope);
      expect(input).not.toHaveProperty('status');
      // The Teach page labels it "Proposed by an agent", apart from what a person taught in chat.
      expect(input.source).toBe('agent');
    }
  });

  it('memory_propose refuses an identity number and a project rule with no project', async () => {
    const noProject = await byName(lead, 'memory_propose');
    expect((await noProject.run({ text: 'Use PAN ABCDE1234F for Routeware filings.', scope: 'firm' })).isError).toBe(true);
    expect((await noProject.run({ text: 'This client signs in blue ink.', scope: 'project' })).isError).toBe(true);
    expect(proposeMemory).not.toHaveBeenCalled();
  });

  it('memory_propose says plainly that a rule waits for an admin', async () => {
    const tool = await byName(lead, 'memory_propose');
    const out = await tool.run({ text: 'Always attach the NOC for a rented office.', scope: 'firm' });
    expect(out.content).toMatch(/not in use until/);
  });
});

describe('specialist playbook tools', () => {
  it('memory_search reads the run specialist’s playbook', async () => {
    const tool = await byName(lead, 'memory_search', ROUTEWARE, 'gstr-3b');
    await tool.run({ query: 'ITC' });
    expect(listMemoriesForPrompt).toHaveBeenCalledWith(lead, { engagementId: ROUTEWARE, agentId: 'gstr-3b' });
  });

  it('memory_propose sends a playbook rule for the run’s own agent, still proposed', async () => {
    const tool = await byName(lead, 'memory_propose', ROUTEWARE, 'gstr-3b');
    expect((tool.definition.input_schema.properties as Record<string, { enum?: string[] }>).scope!.enum).toContain('agent');
    const out = await tool.run({ text: 'Check the ITC ledger before the 3B.', scope: 'agent', agentId: 'gstr-1', status: 'approved' });
    expect(out.content).toMatch(/not in use until/);
    expect(proposeMemory).toHaveBeenCalledWith(lead, expect.objectContaining({ scope: 'agent', agentId: 'gstr-3b', source: 'agent', engagementId: null }));
    expect(proposeMemory.mock.calls[0]![1]).not.toHaveProperty('status');
  });

  it('memory_propose has no agent scope when the run is not a specialist', async () => {
    const tool = await byName(lead, 'memory_propose', ROUTEWARE);
    expect((tool.definition.input_schema.properties as Record<string, { enum?: string[] }>).scope!.enum).not.toContain('agent');
    expect((await tool.run({ text: 'Check the ITC ledger before the 3B.', scope: 'agent' })).isError).toBe(true);
    expect(proposeMemory).not.toHaveBeenCalled();
  });
});

describe('Zoho MCP tools (ask-general 4.7)', () => {
  const zohoTools = [
    { name: 'ZohoBooks_list_invoices', description: 'List invoices', inputSchema: { type: 'object', properties: {} }, readOnly: true },
    { name: 'ZohoBooks_create_invoice', description: 'Create an invoice', inputSchema: { type: 'object', properties: { total: { type: 'number' } } }, readOnly: false },
  ];

  it('offers nothing from Zoho MCP when it is not connected', async () => {
    const names = (await buildAgentTools(deps(lead))).map((t) => t.definition.name);
    expect(names.some((n) => n.startsWith('mcp_'))).toBe(false);
    // The card action is never offered under its own name.
    expect(names).not.toContain(actionToolName('mcp.zohoCall'));
  });

  it('offers the listed tools; a read runs, a write only saves an mcp.zohoCall card', async () => {
    listZohoMcpTools.mockResolvedValue(zohoTools);
    callZohoMcpTool.mockResolvedValue({ ok: true, isError: false, text: '<document>\nINV-1\n</document>' });
    const tools = await buildAgentTools(deps(lead));
    const read = tools.find((t) => t.definition.name === 'mcp_zoho_ZohoBooks_list_invoices')!;
    const write = tools.find((t) => t.definition.name === 'mcp_zoho_ZohoBooks_create_invoice')!;
    expect([read.kind, write.kind]).toEqual(['read', 'action']);
    expect((await read.run({})).content).toContain('INV-1');
    callZohoMcpTool.mockClear();
    const out = await write.run({ total: 1180 });
    expect(out.approval?.changesetId).toBe('33333333-3333-4333-8333-333333333333');
    expect(callZohoMcpTool).not.toHaveBeenCalled();
    const saved = createAskChangeset.mock.calls[0]![1] as { draft: { tier: string; rows: Array<{ action: string; target: unknown; newValue: unknown }> } };
    expect(saved.draft.tier).toBe('T2');
    expect(saved.draft.rows[0]).toMatchObject({ action: 'mcp.zohoCall', target: { tool: 'ZohoBooks_create_invoice' }, newValue: JSON.stringify({ total: 1180 }) });
  });

  it('leaves the write tools out when T2 is switched off', async () => {
    vi.stubEnv('ASK_KILL_TIERS', 'T2');
    try {
      listZohoMcpTools.mockResolvedValue(zohoTools);
      const names = (await buildAgentTools(deps(lead))).map((t) => t.definition.name);
      expect(names).toContain('mcp_zoho_ZohoBooks_list_invoices');
      expect(names).not.toContain('mcp_zoho_ZohoBooks_create_invoice');
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
